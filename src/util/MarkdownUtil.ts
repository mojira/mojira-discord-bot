export class MarkdownUtil {
	/** Builds Jira search link by passing JQL through label parameter */
	public static searchUrl( jql: string ): string {
		// Quotes stay encoded, as raw ones are dropped from link button URLs
		const value = encodeURIComponent( `"|${ jql }|key="` ).replace( /%2C|%3D|%7C/g, decodeURIComponent ).replace( /%20/g, '+' );
		return `https://bugs.mojang.com/browse/MC?label=${ value }`;
	}

	public static timestamp( timestamp: number | Date, style?: string ): string {
		if ( timestamp instanceof Date ) {
			timestamp = Math.floor( timestamp.getTime() / 1_000 );
		}

		if ( style ) {
			return `<t:${ timestamp }:${ style }>`;
		} else {
			return `<t:${ timestamp }>`;
		}
	}

	/**
	 * Converts JIRA markdown to Discord markdown + headings
	 * Partially adapted from https://github.com/kylefarris/J2M
	 *
	 * @param text The text that should be converted
	 */
	public static jira2md( text: string ): string {
		return text
			// Unordered lists
			.replace(
				/^[ \t]*(#+)\s+/gm,
				( _match, nums ) => Array( nums.length ).join( '    ' ) + '1. '
			)
			// Headers 1-6
			.replace(
				/^h([0-6])\.(.*)$/gm,
				( _match, level, content ) => Array( parseInt( level ) + 1 ).join( '#' ) + content
			)
			// Bold
			.replace( /\*(\S.*)\*/g, '**$1**' )
			// Monospaced text
			.replace( /\{\{([^}]+)\}\}/g, '`$1`' )
			// Inserts / underline
			.replace( /\+([^+]*)\+/g, '__$1__' )
			// Remove superscript
			.replace( /\^([^^]*)\^/g, '$1' )
			// Remove subscript
			.replace( /~([^~]*)~/g, '$1' )
			// Strikethrough
			.replace( /(\s+)-(\S+.*?\S)-(\s+)/g, '$1~~$2~~$3' )
			// Code Block
			.replace( /\{code([^}]+)?\}[^]*\n?\{code\}/gm, '' )
			// Pre-formatted text
			.replace( /{noformat}/g, '```' )
			// Un-named Links
			.replace( /\[([^|]+?)\]/g, '$1' )
			// Remove images
			.replace( /!(.+)!/g, '' )
			// Named links
			.replace( /\[(.+?)\|(.+?)\]/g, '[$1]($2)' )
			// Single paragraph block quote
			.replace( /^bq\.\s+/gm, '> ' )
			// Block quote
			.replace( /\{quote\}\s*([\s\S]+)\{quote\}/, ( _match, quote ) => quote.replace( /^(.+)$/gm, '> $1\n' ) )
			// Remove color
			.replace( /\{color:[^}]+\}([^]*)\{color\}/gm, '$1' )
			// Remove panel
			.replace( /\{panel:title=([^}]*)\}\n?([^]*?)\n?\{panel\}/gm, '' )
			// Remove table header
			.replace( /^[ \t]*((\|\|[^|]+)+\|\|)[ \t]*$/gm, '' )
			// Remove table rows
			.replace( /^[ \t]*((\|[^|]+)+\|)[ \t]*$/gm, '' );
	}
}
