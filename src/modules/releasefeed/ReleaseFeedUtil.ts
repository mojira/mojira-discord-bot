import { APIContainerComponent, ButtonBuilder, ButtonStyle, ComponentType, ContainerBuilder, MediaGalleryBuilder, SeparatorBuilder } from 'discord.js';
import { AccentColor } from './AccentColor.js';
import { ArticleImage } from './ChangelogArticles.js';
import { Post } from './Release.js';

export class ReleaseFeedUtil {
	private static readonly requestTimeout = 30 * 1000;
	private static readonly accentColor = 0x7E956B;

	private static readonly entities: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: '\'', nbsp: ' ' };

	/**
	 * Response text of URL, failing on error status or timeout
	 */
	public static async request( url: string, headers?: Record<string, string> ): Promise<string> {
		return ( await this.get( url, headers ) ).text();
	}

	/**
	 * Response of URL, failing on error status or timeout
	 */
	public static async get( url: string, headers?: Record<string, string> ): Promise<Response> {
		const response = await this.find( url, headers );
		if ( response === undefined ) {
			throw new Error( `${ url } responded with 404` );
		}

		return response;
	}

	/**
	 * Response of URL, unless it doesn't exist, failing on other error statuses or timeout
	 */
	public static async find( url: string, headers?: Record<string, string> ): Promise<Response | undefined> {
		const response = await fetch( url, { headers: { 'User-Agent': 'Mojira', ...headers }, signal: AbortSignal.timeout( this.requestTimeout ) } );
		if ( response.status === 404 ) return undefined;
		if ( !response.ok ) {
			throw new Error( `${ url } responded with ${ response.status }` );
		}

		return response;
	}

	/**
	 * Same address with path letters percent-encoded by current second, a cache key CDNs ignoring query strings haven't stored yet
	 */
	public static uncached( url: string ): string {
		const parsed = new URL( url );
		const chars = [ ...parsed.pathname ];

		// Leaves locale segment unencoded
		const start = parsed.pathname.indexOf( '/', 1 );
		const letters = chars.flatMap( ( char, index ) => index > start && /[a-z]/i.test( char ) ? [ index ] : [] ).slice( 0, 20 );

		// Combinations repeat after 2^letters - 1 seconds, past CDN cache lifetimes of up to 5 minutes for 9 letters or more
		const mask = Math.floor( Date.now() / 1000 ) % ( 2 ** letters.length - 1 ) + 1;
		letters.forEach( ( index, bit ) => {
			if ( mask & 2 ** bit ) chars[index] = `%${ chars[index].charCodeAt( 0 ).toString( 16 ).toUpperCase() }`;
		} );
		return `${ parsed.origin }${ chars.join( '' ) }${ parsed.search }`;
	}

	/**
	 * First paragraph before first given heading as plain text, skipping publishing and update dates
	 */
	public static getIntro( html: string, heading: string ): string {
		return html.split( heading )[0]
			.split( /<p(?:\s[^>]*)?>/ )
			.slice( 1 )
			// Paragraph ends at its closing tag or next heading, and blank lines inside it split it too
			.flatMap( paragraph => this.decode( paragraph.replace( /<(?:\/p>|h\d)[\s\S]*/, '' ).replace( /<br\s*\/?>/g, '\n' ).replace( /<[^>]*>/g, '' ) ).split( /\n\s*\n/ ) )
			.map( paragraph => paragraph.trim() )
			.find( paragraph => paragraph !== '' && !/^(?:Posted|Published|Update):/.test( paragraph ) ) ?? '';
	}

	/**
	 * Title in lowercase with words joined by hyphens, like minecraft.net article addresses
	 */
	public static slugify( title: string ): string {
		return title.toLowerCase().replace( /[^a-z0-9]+/g, '-' ).replace( /^-|-$/g, '' );
	}

	/**
	 * Text with HTML entities replaced by their characters
	 */
	public static decode( text: string ): string {
		return text
			.replace( /&#x([\da-f]+);?/gi, ( _, hex: string ) => String.fromCodePoint( parseInt( hex, 16 ) ) )
			.replace( /&#(\d+);?/g, ( _, code: string ) => String.fromCodePoint( Number( code ) ) )
			.replace( /&(amp|lt|gt|quot|apos|nbsp);/g, ( _, name: string ) => this.entities[name] );
	}

	/**
	 * Container with post's byline, heading, intro and link buttons
	 */
	public static createContainer( post: Post ): ContainerBuilder {
		return new ContainerBuilder()
			.setAccentColor( this.accentColor )
			.addTextDisplayComponents(
				text => text.setContent( `-# ${ post.author }` ),
				text => text.setContent( `## ${ post.heading }${ post.intro ? `\n${ post.intro }` : '' }` ),
			)
			.addSeparatorComponents( separator => separator.setDivider( false ) )
			.addActionRowComponents( row => row.setComponents(
				new ButtonBuilder().setStyle( ButtonStyle.Link ).setLabel( 'Read Changelog' ).setURL( post.changelog ),
				new ButtonBuilder().setStyle( ButtonStyle.Link ).setLabel( 'Visit Wiki' ).setURL( post.wiki ),
			) );
	}

	/**
	 * Container with attached image above its content and accent taken from image
	 */
	public static addImage( container: APIContainerComponent, image: ArticleImage ): APIContainerComponent {
		return {
			...container,
			accent_color: AccentColor.fromImage( image.data ) ?? container.accent_color,
			components: [
				new MediaGalleryBuilder().addItems( item => item.setURL( `attachment://${ image.name }` ) ).toJSON(),
				new SeparatorBuilder().setDivider( false ).toJSON(),
				...container.components,
			],
		};
	}

	/**
	 * Container with link buttons pointing to one address pointing to another instead
	 */
	public static replaceLink( container: APIContainerComponent, from: string, to: string ): APIContainerComponent {
		return {
			...container,
			components: container.components.map( component => component.type !== ComponentType.ActionRow ? component : {
				...component,
				components: component.components.map( button => 'url' in button && button.url === from ? { ...button, url: to } : button ),
			} ),
		};
	}
}
