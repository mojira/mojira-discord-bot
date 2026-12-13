import { ReleaseFeedConfig } from '../../core/BotConfig.js';
import { Post, Release } from './Release.js';
import { ReleaseFeedUtil } from './ReleaseFeedUtil.js';
import { AppEmojiUtil } from '../../util/AppEmojiUtil.js';

interface JavaPatchNote {
	title: string;
	version: string;
	type: string;
	date: string;
	contentPath: string;
	// Article intro, for guessed entries without launcher changelog yet
	intro?: string;
}

interface ManifestVersion {
	id: string;
	type: string;
	releaseTime: string;
}

export class JavaReleases {
	private readonly hotfixWindow = 6 * 60 * 60 * 1000;

	private static readonly kinds: Record<string, string> = { snapshot: 'Snapshot', pre: 'Pre-Release', rc: 'Release Candidate' };

	private readonly config: ReleaseFeedConfig;

	constructor( config: ReleaseFeedConfig ) {
		this.config = config;
	}

	/**
	 * Java releases from launcher patch notes, newest first, preceded by newer manifest versions patch notes don't list yet but whose changelog or article is out
	 */
	public async getReleases(): Promise<Release[]> {
		const [ { entries }, { versions } ] = await Promise.all( [
			ReleaseFeedUtil.request( ReleaseFeedUtil.uncached( 'https://launchercontent.mojang.com/v2/javaPatchNotes.json' ) ),
			ReleaseFeedUtil.request( ReleaseFeedUtil.uncached( 'https://piston-meta.mojang.com/mc/game/version_manifest_v2.json' ) ),
		].map( async request => JSON.parse( await request ) ) ) as [ { entries: JavaPatchNote[] }, { versions: ManifestVersion[] } ];

		const latest = Date.parse( entries[0].date );
		const unlisted = versions.filter( version => Date.parse( version.releaseTime ) > latest && !entries.some( entry => entry.version === version.id ) );
		const guessed = ( await Promise.all( unlisted.map( version => this.guessEntry( version ) ) ) ).flatMap( entry => entry ? [ entry ] : [] );

		const all = [ ...guessed, ...entries ];
		return all.map( ( entry, index ) => ( {
			id: entry.version,
			createPost: () => this.createPost( entry, this.getAnnouncedEntry( all.slice( index ) ) ),
		} ) );
	}

	/**
	 * Version name used in patch notes titles, like "26.4 Release Candidate 1" for 26.4-rc-1, undefined for ids in other formats like hotfixes
	 */
	public static getVersionName( id: string ): string | undefined {
		const match = /^(\d+\.\d+(?:\.\d+)?)(?:-(snapshot|pre|rc)-(\d+))?$/.exec( id );
		if ( match === null ) return undefined;

		const [ , number, kind, count ] = match;
		return kind ? `${ number } ${ this.kinds[kind] } ${ count }` : number;
	}

	/**
	 * Patch notes entry predicted from manifest version's name, if launcher changelog or article exists at predicted address
	 */
	private async guessEntry( version: ManifestVersion ): Promise<JavaPatchNote | undefined> {
		const name = JavaReleases.getVersionName( version.id );
		if ( name === undefined ) return undefined;

		const title = name.includes( ' ' ) ? `Minecraft ${ name }` : `Minecraft: Java Edition ${ name }`;
		const contentPath = `javaPatchNotes/${ ReleaseFeedUtil.slugify( name ) }.json`;
		const [ content, article ] = await Promise.all( [
			ReleaseFeedUtil.find( ReleaseFeedUtil.uncached( `https://launchercontent.mojang.com/v2/${ contentPath }` ) ),
			ReleaseFeedUtil.find( ReleaseFeedUtil.uncached( `https://www.minecraft.net/en-us/article/${ ReleaseFeedUtil.slugify( title ) }` ) ),
		] );

		const entry = { title, version: version.id, type: version.type, date: version.releaseTime, contentPath };
		if ( content ) return entry;

		// Falls back to article's intro, identical to launcher changelog's and often out minutes earlier
		const intro = article && ReleaseFeedUtil.getIntro( ( await article.text() ).split( 'class="article-text"' )[1] ?? '', '<h' );
		return intro ? { ...entry, intro } : undefined;
	}

	/**
	 * Entry whose changelog covers first one, skipping hotfixes
	 */
	private getAnnouncedEntry( entries: JavaPatchNote[] ): JavaPatchNote {
		const [ entry, previous ] = entries;
		const hotfix = previous !== undefined && entry.type !== 'release' && Date.parse( entry.date ) - Date.parse( previous.date ) < this.hotfixWindow;
		return hotfix ? this.getAnnouncedEntry( entries.slice( 1 ) ) : entry;
	}

	/**
	 * Post for Java release with its intro, changelog and wiki page
	 */
	private async createPost( entry: JavaPatchNote, announced: JavaPatchNote ): Promise<Post> {
		const intro = entry.intro ?? ReleaseFeedUtil.getIntro( ( JSON.parse( await ReleaseFeedUtil.request(
			ReleaseFeedUtil.uncached( `https://launchercontent.mojang.com/v2/${ entry.contentPath }` )
		) ) as { body: string } ).body, '<h1' );
		const version = this.getVersion( entry );
		const slug = ReleaseFeedUtil.slugify( announced.title );

		return {
			author: `${ AppEmojiUtil.get( 'villager' ) } Written By Java Team`,
			heading: `Minecraft: Java Edition ${ version }`,
			intro,
			changelog: `https://www.minecraft.net/article/${ slug }`,
			wiki: `https://minecraft.wiki/w/Java_Edition_${ version.replaceAll( ' ', '_' ) }`,
			version: this.getVersion( announced ),
			...announced === entry ? { article: slug } : { parent: announced.version },
		};
	}

	private getVersion( entry: JavaPatchNote ): string {
		return entry.title.replace( /^Minecraft(?:: Java Edition)? /, '' );
	}
}
