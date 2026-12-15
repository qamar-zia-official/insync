export interface SendNotificationInput {
  readonly subject: string;
  readonly body: string;
}

export interface NotificationSender {
  send(input: SendNotificationInput): Promise<void>;
}
