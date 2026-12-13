import { ApplicationEmoji, BufferResolvable, Client, Snowflake, User } from 'discord.js';
import log4js from 'log4js';
import { PNG } from 'pngjs';

export class UploadedEmojiUtil {
	private static logger = log4js.getLogger( 'UploadedEmojiUtil' );

	private static readonly maxEmojis = 25;
	private static readonly avatarSize = 64;

	// Pending or finished uploads by key, least recently used first
	private static readonly emojis = new Map<string, Promise<ApplicationEmoji | undefined>>();

	/**
	 * Kept or new upload of custom emoji bot can't use
	 */
	public static getCopy( client: Client<true>, id: Snowflake, animated: boolean ): Promise<ApplicationEmoji | undefined> {
		return this.get( client, id, `upload_${ id }`, async () => `https://cdn.discordapp.com/emojis/${ id }.${ animated ? 'gif' : 'png' }` );
	}

	/**
	 * Kept or new upload of user's avatar cut to circle, named after username
	 */
	public static getAvatar( user: User ): Promise<ApplicationEmoji | undefined> {
		return this.get( user.client, user.id, user.username.replace( /\./g, '_' ), async () => {
			const response = await fetch( user.displayAvatarURL( { extension: 'png', size: this.avatarSize } ) );
			const avatar = PNG.sync.read( Buffer.from( await response.arrayBuffer() ) );
			const radius = avatar.width / 2;
			for ( let y = 0; y < avatar.height; y++ ) {
				for ( let x = 0; x < avatar.width; x++ ) {
					// Pixel coverage of circle, softening its edge
					const coverage = Math.min( 1, Math.max( 0, radius - Math.hypot( x + 0.5 - radius, y + 0.5 - radius ) + 0.5 ) );
					avatar.data[( y * avatar.width + x ) * 4 + 3] *= coverage;
				}
			}
			return PNG.sync.write( avatar );
		} );
	}

	/**
	 * Kept or new upload under key, deleting least recently used uploads beyond limit
	 */
	private static get( client: Client<true>, key: string, name: string, image: () => Promise<BufferResolvable> ): Promise<ApplicationEmoji | undefined> {
		const emoji = this.emojis.get( key ) ?? this.upload( client, key, name, image );

		// Marks upload as most recently used
		this.emojis.delete( key );
		this.emojis.set( key, emoji );

		for ( const [ oldest, upload ] of this.emojis ) {
			if ( this.emojis.size <= this.maxEmojis ) break;
			this.emojis.delete( oldest );
			void upload.then( old => old?.delete() ).catch( ( err: unknown ) => {
				this.logger.warn( `Error while deleting uploaded emoji ${ oldest }`, err );
			} );
		}
		return emoji;
	}

	/**
	 * Uploads image as app emoji, untracking it under key if upload fails
	 */
	private static async upload( client: Client<true>, key: string, name: string, image: () => Promise<BufferResolvable> ): Promise<ApplicationEmoji | undefined> {
		try {
			return await client.application.emojis.create( { attachment: await image(), name } );
		} catch ( err ) {
			this.logger.warn( `Error while uploading emoji ${ key }`, err );
			this.emojis.delete( key );
			return undefined;
		}
	}

	/**
	 * Deletes all uploads of this run
	 */
	public static async clear(): Promise<void> {
		const uploads = [ ...this.emojis.values() ];
		this.emojis.clear();
		await Promise.all( uploads.map( upload => upload.then( emoji => emoji?.delete() ).catch( ( err: unknown ) => {
			this.logger.warn( 'Error while deleting uploaded emoji', err );
		} ) ) );
	}
}
