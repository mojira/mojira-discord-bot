import {
	ActionRowBuilder, ButtonBuilder, ButtonStyle, Component, ComponentType, ContainerBuilder, escapeMarkdown,
	Message, PartialMessage, SeparatorBuilder, SeparatorSpacingSize, Snowflake, TextDisplayBuilder, User,
} from 'discord.js';
import { JiraError, Version2Models } from 'jira.js';
import BotConfig, { FilterFeedConfig } from '../core/BotConfig.js';
import MojiraBot from '../core/MojiraBot.js';
import { AppEmojiUtil } from './AppEmojiUtil.js';
import { MarkdownUtil } from './MarkdownUtil.js';
import { UploadedEmojiUtil } from './UploadedEmojiUtil.js';

type Issue = Omit<Version2Models.Issue, 'fields'> & { fields: Partial<Version2Models.Fields> & { customfield_10054?: { value: string }, customfield_10049?: { value: string } } };

// Details shown next to issue ID in this order, status or priority where set, comments and votes from given count
export interface IssueDetails {
	status?: 'status' | 'priority';
	created?: boolean;
	hotfix?: boolean;
	reporter?: boolean;
	comments?: number;
	votes?: number;
}

export class IssueUtil {
	// Fields each detail needs, with confirmation status in customfield_10054 and priority in customfield_10049
	private static readonly detailFields: Record<keyof IssueDetails, string[]> = {
		status: [ 'resolution', 'fixVersions', 'customfield_10054', 'customfield_10049' ],
		created: [ 'created' ],
		hotfix: [ 'fixVersions' ],
		reporter: [ 'reporter' ],
		comments: [ 'comment' ],
		votes: [ 'votes' ],
	};

	// Rendered lines and characters per line description is cut to
	private static readonly descriptionLines = 3;
	private static readonly descriptionLineWidth = 88;

	// Issues shown in compact preview, with details shown per issue in compact and search previews by default
	public static readonly listedIssues = 10;
	private static readonly compactDetails: IssueDetails = { status: 'status' };

	/** Details shown in single issue preview */
	private static get previewDetails(): IssueDetails {
		return { status: 'status', created: true, reporter: true, comments: BotConfig.minPreviewComments, votes: BotConfig.minPreviewVotes };
	}

	// Invoker ID bits per component ID, with chunk position in bits above
	private static readonly invokerChunkBits = 21n;
	private static readonly invokerChunkMask = ( 1n << IssueUtil.invokerChunkBits ) - 1n;

	/** Pattern matching issue ID of configured projects in issueid group */
	public static get pattern(): string {
		return `(?<issueid>(?:${ BotConfig.projects.join( '|' ) })-\\d+)`;
	}

	/** Regex matching issue IDs in text, respecting required and forbidden prefix */
	public static getMentionRegex(): RegExp {
		return new RegExp( `(?<=^|[^${ BotConfig.forbiddenTicketPrefix }])(?<=${ BotConfig.requiredTicketPrefix })(${ this.pattern })`, 'g' );
	}

	/** Regex matching bug tracker issue links */
	public static getLinkRegex(): RegExp {
		return new RegExp( `https?://bugs\\.mojang\\.com/(?:browse|projects/\\w+/issues)/${ this.pattern }`, 'g' );
	}

	/** Container previewing issue's summary, description start and details, headed by shown invoker's avatar if given */
	public static async getPreview( id: string, invoker?: Snowflake, shownInvoker?: User ): Promise<ContainerBuilder> {
		const { key, fields } = await this.getIssue( id );
		const avatar = shownInvoker && await UploadedEmojiUtil.getAvatar( shownInvoker );
		const description = this.getDescription( fields.description ?? '', fields.summary ?? '' );

		const title = `### ${ avatar ? `${ avatar } ` : '' }[${ key }](https://bugs.mojang.com/browse/${ key })  ${ this.getPlainText( fields.summary ?? '' ) }`;

		const preview = new ContainerBuilder()
			.addTextDisplayComponents( text => text.setContent( description ? `${ title }\n${ description }` : title ) )
			.addSeparatorComponents( separator => separator.setDivider( false ).setSpacing( SeparatorSpacingSize.Small ) )
			.addTextDisplayComponents( text => text.setContent( this.getDetails( fields, this.previewDetails ) ) );

		// Invoker ID encoded in component IDs
		return this.encodeInvoker( preview, invoker );
	}

	/** Compact preview listing first issues in given order with details and summary, linking search for all if more, naming shown invoker below if given */
	public static async getCompactPreview( ids: string[], invoker?: Snowflake, shown = this.listedIssues, details = this.compactDetails, shownInvoker?: User ): Promise<ContainerBuilder> {
		const searchUrl = ( keys: string[] ): string => MarkdownUtil.searchUrl( `key in(${ keys.join( ',' ) })` );
		const fitting = ids.filter( ( _id, index ) => searchUrl( ids.slice( 0, index + 1 ) ).length <= 512 );
		const names = fitting.map( id => `**${ id }**` );
		const listed = names.length > 1 ? `${ names.slice( 0, -1 ).join( ', ' ) } and ${ names.at( -1 ) }` : names[0];

		let issues: Issue[];
		try {
			( { issues = [] } = await MojiraBot.jira.issueSearch.searchForIssuesUsingJqlEnhancedSearch( {
				jql: `id IN (${ fitting.join( ',' ) })`,
				maxResults: fitting.length,
				fields: this.getFields( details ),
			} ) as { issues?: Issue[] } );
		} catch ( error ) {
			throw new Error( `Couldn't load ${ listed }: ${ ( error as JiraError ).message }` );
		}
		if ( !issues.length ) throw new Error( 'The provided issue IDs **don\'t exist** or are **private**.' );

		// First issues in given order, moved ones with new key last
		const position = ( key: string ): number => fitting.includes( key ) ? fitting.indexOf( key ) : fitting.length;
		issues = issues.sort( ( a, b ) => position( a.key ) - position( b.key ) ).slice( 0, shown );

		// Single preview if others weren't found and invoker given, as one text display has too few component IDs for invoker ID
		if ( issues.length === 1 && invoker ) return this.getPreview( issues[0].key, invoker, shownInvoker );

		const preview = this.addIssues( new ContainerBuilder(), issues, details );
		const more = fitting.length > shown;
		if ( shownInvoker ) {
			const avatar = await UploadedEmojiUtil.getAvatar( shownInvoker );
			const parts = [ `${ avatar ? `${ avatar } ` : '' }Mentioned by **${ escapeMarkdown( shownInvoker.username ) }**` ];
			if ( more ) parts.push( `${ AppEmojiUtil.get( 'search' ) } [All ${ fitting.length } issues](${ searchUrl( fitting ) })` );
			this.addSeparator( preview, false ).addTextDisplayComponents( text => text.setContent( `-# ${ parts.map( part => part.replace( / /g, ' ' ) ).join( '   ' ) }` ) );
		} else if ( more ) {
			this.addLink( this.addSeparator( preview, false ), `View all ${ fitting.length } issues`, searchUrl( fitting ) );
		}
		return this.encodeInvoker( preview, invoker );
	}

	/** Container with searched query, first results and link to all if more, undefined if none */
	public static async getSearchPreview( jql: string, query: string, shown: number, invoker?: Snowflake ): Promise<ContainerBuilder | undefined> {
		const [ { issues = [] }, { count = 0 } ] = await Promise.all( [
			MojiraBot.jira.issueSearch.searchForIssuesUsingJqlEnhancedSearch( {
				// Newest first, matching tracker's search
				jql: `${ jql } ORDER BY created DESC`, maxResults: shown, fields: this.getFields( this.compactDetails ),
			} ) as Promise<{ issues?: Issue[] }>,
			MojiraBot.jira.issueSearch.countIssues( { jql } ),
		] );
		if ( !issues.length ) return undefined;

		const total = Math.max( count, issues.length );
		const preview = this.addHeader( this.addIssues( new ContainerBuilder(), issues, this.compactDetails ), `Results for "${ escapeMarkdown( query ) }"`, 'search' );

		const url = MarkdownUtil.searchUrl( jql );
		if ( total > issues.length && url.length <= 512 ) this.addLink( this.addSeparator( preview, true ), `View all ${ total } issues`, url );
		return this.encodeInvoker( preview, invoker );
	}

	/** Compact preview of feed's issues in given order, headed by feed's title for their number */
	public static async getFeedPreview( ids: string[], feed: FilterFeedConfig ): Promise<ContainerBuilder> {
		const title = ids.length > 1
			? feed.title.replace( /\{\{num\}\}/g, ids.length.toString() )
			: feed.titleSingle || feed.title.replace( /\{\{num\}\}/g, '1' );
		return this.addHeader( await this.getCompactPreview( ids, undefined, undefined, feed.details ), title, feed.titleEmoji );
	}

	/** Container with heading of text, after emoji if given, above divider inserted before its components */
	private static addHeader( preview: ContainerBuilder, text: string, emoji?: string ): ContainerBuilder {
		return preview.spliceComponents( 0, 0,
			new TextDisplayBuilder().setContent( `### ${ emoji ? `${ AppEmojiUtil.get( emoji ) } ` : '' }${ text }` ),
			new SeparatorBuilder().setDivider( true ).setSpacing( SeparatorSpacingSize.Small ) );
	}

	/** Container telling search for query found no results */
	public static getNoResultsPreview( query: string ): ContainerBuilder {
		return new ContainerBuilder()
			.addTextDisplayComponents( text => text.setContent( `${ AppEmojiUtil.get( 'search' ) } Found no results for "${ escapeMarkdown( query ) }"` ) );
	}

	/** Container with warning emoji before message */
	public static getWarning( message: string ): ContainerBuilder {
		return new ContainerBuilder().addTextDisplayComponents( text => text.setContent( `${ AppEmojiUtil.get( 'warn' ) } ${ message }` ) );
	}

	/** Container with text display per issue holding key, details and summary, spaced by separators */
	private static addIssues( preview: ContainerBuilder, issues: Issue[], details: IssueDetails ): ContainerBuilder {
		issues.forEach( ( { key, fields }, index ) => {
			const title = [ `[**${ key }**](https://bugs.mojang.com/browse/${ key })`, this.getDetails( fields, details ) ].filter( Boolean ).join( '   ' );
			if ( index ) this.addSeparator( preview, false );
			preview.addTextDisplayComponents( text => text.setContent( `${ title }\n${ this.getPlainText( fields.summary ?? '' ) }` ) );
		} );
		return preview;
	}

	/** Container with small separator added, with or without divider line */
	private static addSeparator( preview: ContainerBuilder, divider: boolean ): ContainerBuilder {
		return preview.addSeparatorComponents( separator => separator.setDivider( divider ).setSpacing( SeparatorSpacingSize.Small ) );
	}

	/** Container with link button added in its own action row */
	private static addLink( preview: ContainerBuilder, label: string, url: string ): ContainerBuilder {
		return preview.addActionRowComponents( new ActionRowBuilder<ButtonBuilder>().addComponents(
			new ButtonBuilder().setStyle( ButtonStyle.Link ).setLabel( label ).setURL( url )
		) );
	}

	/** Invoker ID decoded from preview's component IDs */
	public static getInvoker( message: Message | PartialMessage ): Snowflake | undefined {
		const [ preview ] = message.components;
		if ( preview?.type !== ComponentType.Container ) return undefined;

		const components = preview.components.flatMap<Component>( component =>
			component.type === ComponentType.ActionRow ? [ component, ...component.components ] : [ component ] );
		const chunks = components.map( component => BigInt( component.id ?? 0 ) ).filter( id => id >> this.invokerChunkBits );
		if ( chunks.length !== components.length ) return undefined;

		return chunks.reduce( ( invoker, id ) =>
			invoker | ( id & this.invokerChunkMask ) << this.invokerChunkBits * ( ( id >> this.invokerChunkBits ) - 1n ), 0n
		).toString();
	}

	/** Preview with invoker ID encoded, split into chunks across IDs of its components */
	private static encodeInvoker( preview: ContainerBuilder, invoker?: Snowflake ): ContainerBuilder {
		if ( invoker ) {
			const components = preview.components.flatMap( component =>
				component instanceof ActionRowBuilder ? [ component, ...component.components ] : [ component ] );
			components.forEach( ( component, index ) => component.setId( Number(
				BigInt( index + 1 ) << this.invokerChunkBits | BigInt( invoker ) >> this.invokerChunkBits * BigInt( index ) & this.invokerChunkMask
			) ) );
		}
		return preview;
	}

	/** Issue with preview fields, throwing readable error if it can't be retrieved */
	private static async getIssue( id: string ): Promise<Issue> {
		try {
			return await MojiraBot.jira.issues.getIssue( { issueIdOrKey: id, fields: [ 'description', ...this.getFields( this.previewDetails ) ] } );
		} catch ( error ) {
			const jiraError = error as JiraError;
			const messages: Record<number, string> = {
				404: 'The provided issue ID **doesn\'t exist**.',
				403: 'The provided issue ID is **private**.',
				401: 'The provided issue ID is **private**.',
			};
			const message = jiraError.response && messages[jiraError.status ?? 0];
			throw new Error( message || `Couldn't load **${ id }**: ${ jiraError.message }` );
		}
	}

	/** Summary and fields given details need */
	private static getFields( details: IssueDetails ): string[] {
		return [ 'summary', ...( Object.keys( details ) as ( keyof IssueDetails )[] ).flatMap( detail => this.detailFields[detail] ) ];
	}

	/** Line of given issue details, priority replacing status if wanted and set */
	private static getDetails( fields: Issue['fields'], details: IssueDetails ): string {
		const { resolution, fixVersions, customfield_10054, customfield_10049, created, reporter, comment, votes } = fields;
		const shown: string[] = [];

		// Priority emojis named after priority without spaces, like priorityVeryImportant
		if ( details.status === 'priority' && customfield_10049 ) {
			shown.push( `${ AppEmojiUtil.get( `priority${ customfield_10049.value.replace( / /g, '' ) }` ) } **${ escapeMarkdown( customfield_10049.value ) }**` );
		} else if ( details.status ) {
			const fixVersion = this.getLatestFixVersion( fixVersions );
			const fixedIn = resolution?.name === 'Fixed' && fixVersion ? ` in ${ fixVersion.name }` : '';
			const status = resolution ? `${ resolution.name }${ fixedIn }` : customfield_10054?.value ?? 'Unresolved';
			shown.push( `${ AppEmojiUtil.get( resolution ? 'resolved' : 'unresolved' ) } **${ escapeMarkdown( status ) }**` );
		}
		if ( details.created && created ) shown.push( `${ AppEmojiUtil.get( 'created' ) } ${ MarkdownUtil.timestamp( new Date( created ), 'R' ) }` );
		if ( details.hotfix && this.getLatestFixVersion( fixVersions )?.name.includes( 'Hotfix' ) ) shown.push( `${ AppEmojiUtil.get( 'fixVersion' ) } **Hotfix**` );
		if ( details.reporter && reporter?.displayName ) {
			shown.push( `${ AppEmojiUtil.get( 'reporter' ) } **${ escapeMarkdown( reporter.displayName ) }**` );
		}
		if ( details.comments !== undefined && comment && comment.total >= details.comments ) {
			shown.push( `${ AppEmojiUtil.get( 'comments' ) } **${ comment.total }**` );
		}
		if ( details.votes !== undefined && votes?.votes !== undefined && votes.votes >= details.votes ) shown.push( `${ AppEmojiUtil.get( 'votes' ) } **${ votes.votes }**` );

		// Non-breaking spaces keep each detail on one line
		return shown.map( detail => detail.replace( / /g, ' ' ) ).join( '   ' );
	}

	/** Latest of fix versions, version IDs growing with creation */
	private static getLatestFixVersion( fixVersions: Issue['fields']['fixVersions'] ): NonNullable<Issue['fields']['fixVersions']>[number] | undefined {
		return [ ...fixVersions ?? [] ].sort( ( a, b ) => Number( b.id ) - Number( a.id ) )[0];
	}

	/** Description as plain text without first heading and repeated summary, lines joined by two spaces and cut to fit preview */
	private static getDescription( description: string, summary: string ): string {
		const text = MarkdownUtil.jira2md( description.replace( /^\s*[\r\n]/gm, '\n' ) )
			// First heading
			.replace( /^#.*$/m, '' )
			// Empty lines
			.replace( /(^|\n)\s*(\n|$)/g, '\n' )
			// Later headings as plain lines
			.replace( /^#+\s*(.*)$/gm, '$1' )
			.trim();

		const lines = this.numberLists( text.split( '\n' ) ).map( line => this.getPlainText( line ) );
		const repeated = this.getPlainText( summary.trim() ).replace( /[.!?:]+$/, '' );
		if ( lines[0].toLowerCase().startsWith( repeated.toLowerCase() ) ) {
			lines[0] = lines[0].slice( repeated.length ).replace( /^[\s.!?:,;-]+/, '' );
		}

		return this.clamp( lines );
	}

	/** Lines with numbered list items counted up per level */
	private static numberLists( lines: string[] ): string[] {
		const counters: number[] = [];
		return lines.map( line => {
			const item = /^(\s*)1\. /.exec( line );
			if ( !item ) {
				counters.length = 0;
				return line;
			}
			const depth = item[1].length;
			counters.length = depth + 1;
			counters[depth] = ( counters[depth] ?? 0 ) + 1;
			return line.replace( '1. ', `${ counters[depth] }. ` );
		} );
	}

	/** Text with formatting removed and remaining Discord markdown escaped, keeping inline code */
	private static getPlainText( text: string ): string {
		return text.split( /(`[^`]+`)/ ).map( ( part, index ) => index % 2 ? part : escapeMarkdown(
			part
				// Masked links as their text
				.replace( /\[([^\]]*)\]\([^)]*\)/g, '$1' )
				// Bold, underline and strikethrough
				.replace( /\*\*(.+?)\*\*|__(.+?)__|~~(.+?)~~/g, ( _match, bold, underline, strike ) => ( bold ?? underline ?? strike ).trim() )
				// Italics
				.replace( /(^|[\s(])([_*])(\S(?:.*?\S)?)\2(?=[\s.,:;!?)]|$)/g, '$1$3' ),
			{ heading: true, bulletedList: true, numberedList: true, maskedLink: true }
		) ).join( '' );
	}

	/** Lines joined by two spaces, cut at word with ellipsis once they exceed description line limit */
	private static clamp( lines: string[] ): string {
		const visibleLength = ( word: string ): number => word.replace( /[*_~`\\]/g, '' ).length;
		// Words with space before them, two spaces at line start
		const words = lines.flatMap( ( line, index ) => ( line.match( /\S+/g ) ?? [] ).map( ( text, position ) => {
			const gap = position ? ' ' : index ? '  ' : '';
			return { text, gap };
		} ) );
		const join = ( kept: typeof words ): string => kept.map( word => word.gap + word.text ).join( '' ).trim();

		const kept: typeof words = [];
		let rows = 1;
		let row = 0;
		for ( const word of words ) {
			const length = visibleLength( word.text );
			if ( row && row + word.gap.length + length > this.descriptionLineWidth ) {
				if ( rows === this.descriptionLines ) {
					while ( kept.length && row + 3 > this.descriptionLineWidth ) row -= visibleLength( kept.pop()?.text ?? '' ) + 1;
					const text = join( kept ).replace( /[.,:;]+$/, '' );
					// Closes inline code cut open
					return `${ text }${ ( text.match( /(?<!\\)`/g )?.length ?? 0 ) % 2 ? '`' : '' }...`;
				}
				rows++;
				row = length;
			} else {
				row += ( row ? word.gap.length : 0 ) + length;
			}
			kept.push( word );
		}
		return join( kept );
	}
}
