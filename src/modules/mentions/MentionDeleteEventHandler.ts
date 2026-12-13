import { MessageReaction, PartialMessageReaction, PartialUser, User } from 'discord.js';
import log4js from 'log4js';
import EventHandler from '../../core/events/EventHandler.js';
import { IssueUtil } from '../../util/IssueUtil.js';

export default class MentionDeleteEventHandler implements EventHandler<'messageReactionAdd'> {
	public readonly eventName = 'messageReactionAdd';

	private logger = log4js.getLogger( 'MentionDeleteEventHandler' );

	public onEvent = async ( { message }: MessageReaction | PartialMessageReaction, user: User | PartialUser ): Promise<void> => {
		this.logger.info( `User ${ user.tag } is attempting to delete message '${ message.id }'` );

		const invoker = IssueUtil.getInvoker( message );
		const userTag = message.embeds[0]?.footer?.text.match( /[a-z0-9_.]{2,32}/ );

		if ( user.id === invoker || ( userTag && user.tag === userTag[0] ) ) {
			try {
				await message.delete();
			} catch ( error ) {
				this.logger.error( error );
			}
		}
	};
}
