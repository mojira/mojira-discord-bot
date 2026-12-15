import { ChatInputCommandInteraction, InteractionCallbackResponse, MessageFlags, SharedSlashCommand, SlashCommandBuilder } from 'discord.js';
import { IssueUtil } from '../../util/IssueUtil.js';
import { ReactionsUtil } from '../../util/ReactionsUtil.js';
import SlashCommand from './commandHandlers/SlashCommand.js';

export default class MooCommand extends SlashCommand {
	public build(): SharedSlashCommand {
		return new SlashCommandBuilder()
			.setName( 'moo' )
			.setDescription( 'Mooooo.' );
	}

	public async run( interaction: ChatInputCommandInteraction ): Promise<boolean> {
		try {
			const preview = await IssueUtil.getPreview( 'MC-772', interaction.user.id );
			const response: InteractionCallbackResponse = await interaction.reply( {
				components: [preview],
				flags: MessageFlags.IsComponentsV2,
				withResponse: true,
			} );
			if ( response?.resource?.message ) {
				await ReactionsUtil.reactToMessage( response.resource.message, ['🐮', '🐄', '🥛'] );
			}
		} catch {
			return false;
		}

		return true;
	}
}
