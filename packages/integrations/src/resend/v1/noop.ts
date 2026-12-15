import type {
  NotificationSender,
  SendNotificationInput,
} from "@repo/application/v1";
import type { Logger } from "@repo/application/v1";

export function createNoopNotificationSender(logger: Logger): NotificationSender {
  return {
    async send(input: SendNotificationInput): Promise<void> {
      logger.debug("notification.noop", { subject: input.subject });
    },
  };
}
