import { APIComponentInContainer, APIContainerComponent, ComponentType, TextDisplayBuilder } from 'discord.js';
import { ReleaseFeedUtil } from './ReleaseFeedUtil.js';

interface Video {
	id: string;
	title: string;
}

export type Videos = Record<string, Video[]>;

export class SlicedlimeVideos {
	private static readonly channels: Record<string, string> = {
		gameplay: 'UCXoqL7S2DjbrJe5ewfmlDvw',
		technical: 'UC2UyQpCGPw01q62SapQSuyw',
	};

	/**
	 * Latest videos of each channel by kind, from YouTube API if keyed, RSS feed otherwise
	 */
	public static async getVideos( key?: string ): Promise<Videos> {
		const videos: Videos = {};
		for ( const [ kind, channel ] of Object.entries( this.channels ) ) {
			videos[kind] = key ? await this.getUploads( channel, key ) : await this.getFeed( channel );
		}

		return videos;
	}

	/**
	 * Latest uploads of channel from YouTube API
	 */
	private static async getUploads( channel: string, key: string ): Promise<Video[]> {
		// Uploads playlist ID is channel ID with UU instead of UC
		const { items } = JSON.parse( await ReleaseFeedUtil.request(
			`https://www.googleapis.com/youtube/v3/playlistItems?part=snippet&maxResults=15&playlistId=UU${ channel.slice( 2 ) }`,
			{ 'X-Goog-Api-Key': key }
		) ) as { items: { snippet: { title: string; resourceId: { videoId: string } } }[] };
		return items.map( ( { snippet } ) => ( { id: snippet.resourceId.videoId, title: snippet.title } ) );
	}

	/**
	 * Latest videos of channel from RSS feed, bypassing cache
	 */
	private static async getFeed( channel: string ): Promise<Video[]> {
		const feed = await ReleaseFeedUtil.request( `https://www.youtube.com/feeds/videos.xml?channel_id=${ channel }&t=${ Date.now() }` );
		return [ ...feed.matchAll( /<yt:videoId>([^<]+)<\/yt:videoId>[\s\S]*?<title>([^<]*)<\/title>/g ) ]
			.map( ( [ , id, title ] ) => ( { id, title: ReleaseFeedUtil.decode( title ) } ) );
	}

	/**
	 * Container with video line listing linked and newly found videos about version, unless none were found
	 */
	public static link( container: APIContainerComponent, version: string, videos: Videos ): APIContainerComponent | undefined {
		const linked = this.getLinked( container );
		const found = Object.keys( this.channels ).filter( kind => !linked.has( kind ) ).flatMap( kind => {
			const video = videos[kind].find( candidate => this.mentions( candidate.title, version ) );
			return video ? [ [ kind, `https://www.youtube.com/watch?v=${ video.id }` ] as const ] : [];
		} );
		if ( found.length === 0 ) return undefined;

		const all = new Map( [ ...linked, ...found ] );
		const links = Object.keys( this.channels ).filter( kind => all.has( kind ) ).map( kind => `[${ kind } changes](${ all.get( kind ) })` );
		const line = new TextDisplayBuilder().setContent( `-# Watch slicedlime's video${ links.length > 1 ? 's' : '' } to get an overview of the ${ links.join( ' and ' ) }.` ).toJSON();

		// Replaces existing video line, or adds it right above buttons
		const components = [ ...container.components ];
		const index = components.findIndex( component => this.isVideoLine( component ) );
		components.splice( index >= 0 ? index : components.findIndex( component => component.type === ComponentType.ActionRow ), index >= 0 ? 1 : 0, line );
		return { ...container, components };
	}

	/**
	 * Whether container still misses video of kind whose channel has none about newer versions yet
	 */
	public static isWaiting( container: APIContainerComponent, videos: Videos, newer: string[] ): boolean {
		const linked = this.getLinked( container );
		return Object.keys( this.channels ).some( kind =>
			!linked.has( kind ) && !videos[kind].some( video => newer.some( version => this.mentions( video.title, version ) ) ) );
	}

	/**
	 * Video links in container's video line by kind
	 */
	private static getLinked( container: APIContainerComponent ): Map<string, string> {
		const line = container.components.find( component => this.isVideoLine( component ) );
		const content = line?.type === ComponentType.TextDisplay ? line.content : '';
		return new Map( [ ...content.matchAll( /\[(\w+) changes\]\(([^)]+)\)/g ) ].map( ( [ , kind, url ] ) => [ kind, url ] ) );
	}

	private static isVideoLine( component: APIComponentInContainer ): boolean {
		return component.type === ComponentType.TextDisplay && component.content.startsWith( '-# Watch slicedlime\'s video' );
	}

	/**
	 * Whether video title is about version, also when listed like "Snapshot(s) 9 & 10"
	 */
	private static mentions( title: string, version: string ): boolean {
		const numbered = /^(.+) (\d+)$/.exec( version );
		if ( numbered === null ) {
			return new RegExp( `Minecraft ${ this.escape( version ) }(?!\\.?\\d| Snapshot| Pre-Release| Release Candidate)`, 'i' ).test( title );
		}

		const listed = new RegExp( `(?<![\\d.])${ this.escape( numbered[1] ) }s? (\\d+(?:(?:\\s*[&,]\\s*|\\s+and\\s+)\\d+)*)`, 'i' ).exec( title );
		return listed !== null && listed[1].split( /\D+/ ).includes( numbered[2] );
	}

	private static escape( text: string ): string {
		return text.replace( /[.*+?^${}()|[\]\\]/g, '\\$&' );
	}
}
