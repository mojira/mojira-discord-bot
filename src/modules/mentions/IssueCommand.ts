import { ChatInputCommandInteraction, ContainerBuilder, MessageFlags, SlashCommandBuilder, SharedSlashCommand } from 'discord.js';
import { ChannelConfigUtil } from '../../util/ChannelConfigUtil.js';
import { IssueUtil } from '../../util/IssueUtil.js';
import SlashCommand from '../../core/commands/commandHandlers/SlashCommand.js';

export default class IssueCommand extends SlashCommand {
	public build(): SharedSlashCommand {
		return new SlashCommandBuilder()
			.setName( 'issue' )
			.setDescription( 'Preview issues from the bug tracker.' )
			.addStringOption( option =>
				option.setName( 'ids' )
					.setDescription( 'One or more issue IDs separated by commas or spaces' )
					.setRequired( true )
			);
	}

	public async run( interaction: ChatInputCommandInteraction ): Promise<boolean> {
		if ( interaction.channel === null ) return false;

		if ( ChannelConfigUtil.commandsDisabled( interaction.channel ) ) return false;

		const input = interaction.options.getString( 'ids', true );
		const issues = input.split( /[\s,]+/ ).filter( issue => issue );
		const issueRegex = new RegExp( `^${ IssueUtil.pattern }$` );

		const invalid = issues.length ? issues.find( issue => !issueRegex.test( issue ) ) : input;
		try {
			if ( invalid !== undefined ) {
				const warning = IssueUtil.getWarning( 'The provided issue ID is **invalid**.' );
				await interaction.reply( { components: [warning], flags: [MessageFlags.Ephemeral, MessageFlags.IsComponentsV2] } );
				return true;
			}

			await interaction.deferReply();
			let container: ContainerBuilder;
			try {
				container = issues.length === 1
					? await IssueUtil.getPreview( issues[0], interaction.user.id )
					: await IssueUtil.getCompactPreview( issues, interaction.user.id );
			} catch ( err ) {
				await interaction.deleteReply();
				const warning = IssueUtil.getWarning( ( err as Error ).message );
				await interaction.followUp( { components: [warning], flags: [MessageFlags.Ephemeral, MessageFlags.IsComponentsV2] } );
				return true;
			}
			await interaction.editReply( { components: [container], flags: MessageFlags.IsComponentsV2 } );
		} catch ( err ) {
			SlashCommand.logger.error( err );
			return false;
		}

		return true;
	}
}
