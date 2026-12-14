import { IssueUtil } from '../../util/IssueUtil.js';
import { FilterFeedConfig } from '../../core/BotConfig.js';
import { Message, MessageFlags, SendableChannels } from 'discord.js';
import log4js from 'log4js';
import Task from '../../core/tasks/Task.js';
import { NewsUtil } from '../../util/NewsUtil.js';
import MojiraBot from '../../core/MojiraBot.js';
import { LoggerUtil } from '../../util/LoggerUtil.js';

export default class FilterFeedTask extends Task {
	private static logger = log4js.getLogger( 'FilterFeedTask' );
	private static lastRunRegex = /\{\{lastRun\}\}/g;

	private feedConfig: FilterFeedConfig;
	private channel: SendableChannels;
	private jql: string;
	private filterFeedEmoji: string;
	private publish: boolean;
	private joinWindow: number;
	private holdSingle: boolean;

	// Issues held back for next preview, and when first of them was found
	private heldTickets: string[] = [];
	private heldSince = 0;

	// Last post with its issues, when its newest issue was added, and whether it's published
	private lastPost?: { message: Message, tickets: string[], updated: number, published: boolean };

	private lastRun: number = 0;

	constructor( feedConfig: FilterFeedConfig, channel: SendableChannels ) {
		super();

		this.feedConfig = feedConfig;
		this.channel = channel;
		this.jql = feedConfig.jql;
		this.filterFeedEmoji = feedConfig.filterFeedEmoji;
		this.publish = feedConfig.publish ?? false;
		this.joinWindow = feedConfig.joinWindow ?? 0;
		this.holdSingle = feedConfig.holdSingle ?? false;
	}

	protected async init(): Promise<void> {
		this.lastRun = new Date().valueOf();
		if ( !this.publish ) return;

		// Publish own unpublished previews among last 10 messages
		try {
			const messages = await this.channel.messages.fetch( { limit: 10 } );
			for ( const message of messages.values() ) {
				if ( message.author.id === message.client.user.id && message.flags.has( MessageFlags.IsComponentsV2 ) && !message.flags.has( MessageFlags.Crossposted ) ) {
					await NewsUtil.publishMessage( message );
				}
			}
		} catch ( error ) {
			FilterFeedTask.logger.error( `[${ this.id }] Could not publish previews left unpublished`, error );
		}
	}

	/** Publishes last post once it's replaced, full or past its join window */
	private async publishLastPost( replaced = false ): Promise<void> {
		const { lastPost } = this;
		if ( !this.publish || !lastPost || lastPost.published ) return;
		if ( !replaced && lastPost.tickets.length < IssueUtil.listedIssues && new Date().valueOf() - lastPost.updated < this.joinWindow ) return;

		lastPost.published = true;
		await NewsUtil.publishMessage( lastPost.message );
	}

	protected async run(): Promise<void> {
		await this.publishLastPost();

		let unknownTickets: string[];

		try {
			const searchResults = await MojiraBot.jira.issueSearch.searchForIssuesUsingJqlEnhancedSearch( {
				jql: this.jql.replace( FilterFeedTask.lastRunRegex, this.lastRun.toString() ),
				fields: ['key'],
			} );

			if ( !searchResults.issues ) {
				FilterFeedTask.logger.error( `[${ this.id }] Error: no issues returned by JIRA` );
				return;
			}

			unknownTickets = searchResults.issues.map( ( { key } ) => key );
		} catch ( err ) {
			FilterFeedTask.logger.error( `[${ this.id }] Error when searching for issues. ${ LoggerUtil.shortenJiraError( err ) }` );
			return;
		}

		const now = new Date().valueOf();
		// Held issues first, without those already in last post
		const tickets = [...new Set( [...this.heldTickets, ...unknownTickets] )].filter( ticket => !this.lastPost?.tickets.includes( ticket ) );

		// Issues edited into last post while it has room and its newest issue is within join window
		const { lastPost } = this;
		let joining = lastPost && now - lastPost.updated < this.joinWindow ? tickets.slice( 0, IssueUtil.listedIssues - lastPost.tickets.length ) : [];

		if ( joining.length && lastPost ) {
			const joined = [...lastPost.tickets, ...joining];
			try {
				await lastPost.message.edit( { components: [await IssueUtil.getFeedPreview( joined, this.feedConfig )] } );
				this.lastPost = { message: lastPost.message, tickets: joined, updated: now, published: false };
			} catch ( error ) {
				// Failed edit drops last post, so joining issues go into new preview
				FilterFeedTask.logger.error( `[${ this.id }] Could not edit last feed message`, error );
				this.lastPost = undefined;
				joining = [];
			}
		}

		const rest = tickets.slice( joining.length );

		// Lone issue held until more appear or join window passes, those past compact limit held for next preview
		const since = this.heldTickets.length && rest[0] === this.heldTickets[0] ? this.heldSince : now;
		const hold = this.holdSingle && rest.length === 1 && now - since < this.joinWindow;
		unknownTickets = hold ? [] : rest.slice( 0, IssueUtil.listedIssues );
		const heldTickets = rest.slice( unknownTickets.length );
		this.heldSince = since;

		try {
			if ( unknownTickets.length ) {
				// Last post published before new one replaces it
				await this.publishLastPost( true );
				const filterFeedMessage = await this.channel.send( {
					flags: MessageFlags.IsComponentsV2,
					components: [await IssueUtil.getFeedPreview( unknownTickets, this.feedConfig )],
				} );
				this.lastPost = { message: filterFeedMessage, tickets: unknownTickets, updated: now, published: false };

				if ( this.filterFeedEmoji !== undefined ) {
					await filterFeedMessage.react( this.filterFeedEmoji );
				}
			}
		} catch ( error ) {
			FilterFeedTask.logger.error( `[${ this.id }] Could not send Discord message`, error );
			return;
		}

		await this.publishLastPost();

		this.heldTickets = heldTickets;
		this.lastRun = new Date().valueOf();
	}

	public asString(): string {
		return `FilterFeedTask[#${ this.id }]`;
	}
}
