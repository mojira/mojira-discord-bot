import { ContainerBuilder, Message, MessageFlags, SendableChannels } from 'discord.js';
import log4js from 'log4js';
import { VersionConfig, VersionFeedConfig } from '../../core/BotConfig.js';
import { NewsUtil } from '../../util/NewsUtil.js';
import MojiraBot from '../../core/MojiraBot.js';
import Task from '../../core/tasks/Task.js';
import { LoggerUtil } from '../../util/LoggerUtil.js';
import { AppEmojiUtil } from '../../util/AppEmojiUtil.js';
import { IssueUtil } from '../../util/IssueUtil.js';
import { Version } from 'jira.js/version3/models';

interface JiraVersion {
	id: string;
	name: string;
	archived: boolean;
	released: boolean;
	releaseDate?: string;
	projectId: number | string;
}

function versionConv( version: Version ): JiraVersion | undefined {
	if (
		version.id === undefined
		|| version.name === undefined
		|| version.archived === undefined
		|| version.released === undefined
		|| version.projectId === undefined
	) return undefined;

	return {
		id: version.id,
		name: version.name,
		archived: version.archived,
		released: version.released,
		releaseDate: version.releaseDate,
		projectId: version.projectId,
	};
}

export type VersionChangeType = 'created' | 'released' | 'unreleased' | 'archived' | 'unarchived' | 'renamed';

interface JiraVersionChange {
	type: VersionChangeType;
	versionId: string;
	message: string;
	details?: string;
}

interface JiraVersionMap {
	[id: string]: JiraVersion;
}

export default class VersionFeedTask extends Task {
	private static logger = log4js.getLogger( 'VersionFeedTask' );

	private channel: SendableChannels;
	private projects: VersionConfig[];
	private versionFeedEmoji: string;
	private scope: number;
	private actions: VersionChangeType[];
	private publish: boolean;

	private cachedVersions: JiraVersionMap = {};
	private lastPost?: { message: Message, versionId: string, type: VersionChangeType | 'rearchived' };
	private unarchivedFixes: { [id: string]: number | undefined } = {};

	constructor( feedConfig: VersionFeedConfig, channel: SendableChannels ) {
		super();

		this.channel = channel;
		this.projects = feedConfig.projects;
		this.versionFeedEmoji = feedConfig.versionFeedEmoji;
		this.scope = feedConfig.scope;
		this.actions = feedConfig.actions;
		this.publish = feedConfig.publish ?? false;
	}

	protected async init(): Promise<void> {
		try {
			for ( const project of this.projects ) {
				const results = await MojiraBot.jira.projectVersions.getProjectVersions( {
					projectIdOrKey: project.name,
					expand: 'id,name,archived,released',
				} );

				for ( const value of results ) {
					const version = versionConv( value );
					if ( version !== undefined ) this.cachedVersions[version.id] = version;
				}
			}
		} catch ( error ) {
			// If any request fails, our cache cannot be used. Return error.
			this.cachedVersions = {};
			throw error;
		}
	}

	protected async run(): Promise<void> {
		const changes = await this.getAllVersionChanges();
		// VersionFeedTask.logger.debug( `[${ this.id }] Gotten ${ changes.length } relevant version changes: ${ VersionFeedTask.stringifyChanges( changes ) }` );

		for ( const change of changes ) {
			try {
				if ( await this.mergeRearchive( change ) ) continue;

				const versionFeedMessage = await this.channel.send( { flags: MessageFlags.IsComponentsV2, components: [VersionFeedTask.getPreview( change )] } );
				this.lastPost = { message: versionFeedMessage, versionId: change.versionId, type: change.type };

				if ( this.publish ) {
					await NewsUtil.publishMessage( versionFeedMessage );
				}

				if ( this.versionFeedEmoji !== undefined ) {
					await versionFeedMessage.react( this.versionFeedEmoji );
				}
			} catch ( error ) {
				VersionFeedTask.logger.error( `[${ this.id }] Could not send Discord message`, error );
			}
		}
	}

	/** Edits re-archive or following unarchive into version's unarchive post while it's feed's last post */
	private async mergeRearchive( change: JiraVersionChange ): Promise<boolean> {
		const { lastPost } = this;
		if ( lastPost?.versionId !== change.versionId ) return false;

		const rearchive = lastPost.type === 'unarchived' && change.type === 'archived';
		if ( !rearchive && !( lastPost.type === 'rearchived' && change.type === 'unarchived' ) ) return false;

		try {
			await lastPost.message.edit( { components: [VersionFeedTask.getPreview( change )] } );
			this.lastPost = { ...lastPost, type: rearchive ? 'rearchived' : 'unarchived' };
			return true;
		} catch ( error ) {
			// Failed edit drops last post and sends change as new post
			VersionFeedTask.logger.error( `[${ this.id }] Could not edit Discord message`, error );
			this.lastPost = undefined;
			return false;
		}
	}

	/** Preview of version change with its details line */
	private static getPreview( change: JiraVersionChange ): ContainerBuilder {
		const preview = new ContainerBuilder();
		if ( change.type === 'released' ) preview.setAccentColor( 0x67AF62 );
		if ( change.details ) preview.addTextDisplayComponents( text => text.setContent( `-# ${ change.details }` ) );
		preview.addTextDisplayComponents( text => text.setContent( change.message ) );
		return preview;
	}

	private async getAllVersionChanges(): Promise<JiraVersionChange[]> {
		const changes: JiraVersionChange[] = [];

		for ( const project of this.projects ) {
			try {
				changes.push( ...await this.getVersionChangesForProject( project.name ) );
			} catch ( error ) {
				VersionFeedTask.logger.error( `[${ this.id }] Error getting version changes for ${ project.name }: ${ LoggerUtil.shortenJiraError( error ) }` );
			}
		}

		return changes.filter( change => this.actions.includes( change.type ) );
	}

	private async getVersionChangesForProject( project: string ): Promise<JiraVersionChange[]> {
		const results = await MojiraBot.jira.projectVersions.getProjectVersionsPaginated( {
			projectIdOrKey: project,
			maxResults: this.scope,
			orderBy: '-sequence',
		} );

		const changes: JiraVersionChange[] = [];

		// VersionFeedTask.logger.debug( `[${ this.id }] Received ${ results.values?.length } versions for project ${ project }` );
		if ( !results.values ) return changes;

		for ( const value of results.values ) {
			try {
				const version = versionConv( value );
				if ( version === undefined ) continue;

				const versionChanges = await this.getVersionChanges( this.cachedVersions[version.id], version );

				if ( versionChanges.length ) {
					this.cachedVersions[version.id] = version;
					changes.push( ...versionChanges );
				}
			} catch ( error ) {
				VersionFeedTask.logger.error( error );
			}
		}

		// VersionFeedTask.logger.debug( `[${ this.id }] Found ${ changes.length } version changes for project ${ project }: ${ VersionFeedTask.stringifyChanges( changes ) }` );

		return changes;
	}

	private async getVersionChanges( previous: JiraVersion, current: JiraVersion ): Promise<JiraVersionChange[]> {
		const changes: JiraVersionChange[] = [];

		if ( previous === undefined ) {
			changes.push( {
				type: 'created',
				versionId: current.id,
				message: `Version **${ current.name }** has been created.`,
			} );
		} else {
			if ( previous.name !== current.name ) {
				changes.push( {
					type: 'renamed',
					versionId: current.id,
					message: `Renamed **${ previous.name }** to **${ current.name }**.`,
				} );
			}

			if ( previous.archived !== current.archived ) {
				if ( current.archived ) {
					changes.push( {
						type: 'archived',
						versionId: current.id,
						message: `Version **${ current.name }** has been archived.`,
					} );
				} else {
					changes.push( {
						type: 'unarchived',
						versionId: current.id,
						message: `Version **${ current.name }** has been unarchived.`,
					} );
				}
			}

			if ( previous.released !== current.released ) {
				if ( current.released ) {
					changes.push( {
						type: 'released',
						versionId: current.id,
						message: `Version **${ current.name }** has been released.`,
					} );
				} else {
					changes.push( {
						type: 'unreleased',
						versionId: current.id,
						message: `Version **${ current.name }** has been unreleased.`,
					} );
				}
			}
		}

		const { details, fixed } = changes.length ? await this.getVersionDetails( current ) : {};
		for ( const change of changes ) {
			change.details = details;

			// Fixed count at unarchive kept while re-archives merge into its post
			if ( change.type === 'unarchived' && !( this.lastPost?.versionId === current.id && this.lastPost.type === 'rearchived' ) ) this.unarchivedFixes[current.id] = fixed;
			if ( change.type === 'archived' && current.id in this.unarchivedFixes ) {
				const unarchivedFixed = this.unarchivedFixes[current.id];
				const added = fixed !== undefined && unarchivedFixed !== undefined ? fixed - unarchivedFixed : 0;
				change.message = `Version **${ current.name }** has been re-archived${ added > 0 ? ` to fix ${ added === 1 ? 'an issue' : `${ added } issues` }` : '' }.`;
			}
		}

		return changes;
	}

	/** Line of version's project and fixed and affected issue counts linking their searches, with fixed count */
	private async getVersionDetails( version: JiraVersion ): Promise<{ details: string, fixed?: number }> {
		const shown: string[] = [];
		let fixed: number | undefined;

		const projectKey = this.projects.find( project => project.id == version.projectId )?.name;
		if ( projectKey ) shown.push( `${ AppEmojiUtil.get( 'project' ) } **${ projectKey }**` );

		try {
			// Excludes private issues from counts, matching public searches
			const publicCount = async ( jql: string ): Promise<number> => ( await MojiraBot.jira.issueSearch.countIssues( { jql: `${ jql } AND level IS EMPTY` } ) ).count ?? 0;
			const [ issuesFixedCount, issuesAffectedCount ] = await Promise.all( [ publicCount( `fixVersion = ${ version.id }` ), publicCount( `affectedVersion = ${ version.id }` ) ] );
			fixed = issuesFixedCount;
			// Compact counts when both fixed and affected values exist
			const issues = ( count: number ): string => issuesFixedCount && issuesAffectedCount ? `${ count }` : `${ count } issue${ count === 1 ? '' : 's' }`;
			if ( issuesFixedCount ) shown.push( `${ AppEmojiUtil.get( 'fixes' ) } [Fixes ${ issues( issuesFixedCount ) }](${ IssueUtil.searchUrl( `fixVersion=${ version.id }`, projectKey ) })` );
			if ( issuesAffectedCount ) shown.push( `${ AppEmojiUtil.get( 'unresolved' ) } [Affects ${ issues( issuesAffectedCount ) }](${ IssueUtil.searchUrl( `versions=${ version.id }`, projectKey ) })` );
		} catch ( error ) {
			VersionFeedTask.logger.error( `[${ this.id }] Error counting version's issues: ${ LoggerUtil.shortenJiraError( error ) }` );
		}

		return { details: IssueUtil.joinDetails( shown ), fixed };
	}

	public asString(): string {
		return `VersionFeedTask[#${ this.id }]`;
	}
}
