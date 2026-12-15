import { ChatInputCommandInteraction, ContainerBuilder, MessageFlags, SharedSlashCommand, SlashCommandBuilder } from 'discord.js';
import SlashCommand from '../../core/commands/commandHandlers/SlashCommand.js';
import BotConfig from '../../core/BotConfig.js';
import { ChannelConfigUtil } from '../../util/ChannelConfigUtil.js';
import { IssueUtil } from '../../util/IssueUtil.js';

export default class SearchCommand extends SlashCommand {
	public build(): SharedSlashCommand {
		return new SlashCommandBuilder()
			.setName( 'search' )
			.setDescription( 'Search for issues in Jira.' )
			.addStringOption( option =>
				option.setName( 'query' )
					.setDescription( 'The query to search for.' )
					.setRequired( true )
			);
	}

	public async run( interaction: ChatInputCommandInteraction ): Promise<boolean> {
		const plainArgs = interaction.options.getString( 'query' )?.replace( /"|<|>|\(|\)|\\/g, '' );

		if ( plainArgs == null ) return false;

		const isPublic = interaction.channel !== null && ChannelConfigUtil.publicSearch( interaction.channel );
		await interaction.deferReply( isPublic ? {} : { flags: [MessageFlags.Ephemeral] } );

		try {
			const searchFilter = `(description ~ "${ plainArgs }" OR summary ~ "${ plainArgs }") AND project in (${ BotConfig.projects.join( ', ' ) })`;
			const preview = await IssueUtil.getSearchPreview( searchFilter, plainArgs, BotConfig.maxSearchResults, interaction.user.id );

			if ( preview === undefined ) {
				await SearchCommand.replyPrivately( interaction, IssueUtil.getNoResultsPreview( plainArgs ), isPublic );
				return true;
			}

			await interaction.editReply( { components: [preview], flags: MessageFlags.IsComponentsV2 } );
		} catch ( error ) {
			SlashCommand.logger.error( error );
			await SearchCommand.replyPrivately( interaction, IssueUtil.getNoResultsPreview( plainArgs ), isPublic );
		}

		return true;
	}

	/** Shows container only to invoker, replacing deferred reply that's public in public search channels */
	private static async replyPrivately( interaction: ChatInputCommandInteraction, container: ContainerBuilder, isPublic: boolean ): Promise<void> {
		if ( !isPublic ) {
			await interaction.editReply( { components: [container], flags: MessageFlags.IsComponentsV2 } );
			return;
		}
		await interaction.deleteReply();
		await interaction.followUp( { components: [container], flags: [MessageFlags.Ephemeral, MessageFlags.IsComponentsV2] } );
	}
}
