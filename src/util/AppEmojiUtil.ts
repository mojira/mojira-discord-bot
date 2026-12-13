import { ApplicationEmoji, Client } from 'discord.js';
import { readdir } from 'fs/promises';
import path from 'path';
import log4js from 'log4js';

export class AppEmojiUtil {
	private static logger = log4js.getLogger( 'AppEmojiUtil' );

	private static readonly folder = 'assets/app-emojis';

	// App emojis managed by ModMail
	private static readonly ignoredPrefix = 'modmail_';

	// Synced app emojis by name
	private static readonly emojis = new Map<string, ApplicationEmoji>();

	/**
	 * Syncs app emojis with PNGs in assets/app-emojis folder, named after file
	 */
	public static async sync( { application }: Client ): Promise<void> {
		if ( application === null ) return;
		try {
			const names = new Set( ( await readdir( this.folder ) )
				.filter( file => path.extname( file ) === '.png' )
				.map( file => path.basename( file, '.png' ) ) );
			const emojis = ( await application.emojis.fetch() )
				.filter( emoji => emoji.name !== null && !emoji.name.startsWith( this.ignoredPrefix ) );

			for ( const emoji of emojis.values() ) {
				if ( emoji.name !== null && names.delete( emoji.name ) ) this.emojis.set( emoji.name, emoji );
				else await emoji.delete();
			}

			for ( const name of names ) {
				this.emojis.set( name, await application.emojis.create( { attachment: path.join( this.folder, `${ name }.png` ), name } ) );
			}
			this.logger.info( `Successfully synced ${ this.emojis.size } app emojis.` );
		} catch ( err ) {
			this.logger.error( 'Error while syncing app emojis', err );
		}
	}

	/**
	 * Markup of synced app emoji, or its name in colons
	 */
	public static get( name: string ): string {
		return this.emojis.get( name )?.toString() ?? `:${ name }:`;
	}
}
