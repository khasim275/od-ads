# Free OD ADS alerts

All alert channels are optional and independent. A database notification is written first, then Telegram, Gmail SMTP, and ntfy are attempted separately. An alert failure never removes a saved lead.

## Telegram

1. Open Telegram and message `@BotFather`.
2. Send `/newbot` and copy the bot token into `TELEGRAM_BOT_TOKEN`.
3. Send any message to the new bot.
4. Open `https://api.telegram.org/bot<TOKEN>/getUpdates` and copy `message.chat.id` into `TELEGRAM_CHAT_ID`.

## Gmail SMTP

1. Enable 2-Step Verification on the Gmail account.
2. Create a Gmail App Password.
3. Set `GMAIL_USER`, `GMAIL_APP_PASSWORD`, and `MAIL_TO` in the local `.env` or hosting secret manager.

Only transactional lead and campaign alerts are sent. The code stops at 400 recipients in a rolling 24-hour window and records the result in `email_log`.

## ntfy (optional)

Install the ntfy app, subscribe to a long random topic, and put that topic in `NTFY_TOPIC`. Anyone who knows the topic can read messages, so never use a predictable topic.

## Testing

Log in as an admin and call `POST /api/admin/test-alert` with `Content-Type: application/json` and `X-Requested-With: XMLHttpRequest`. The endpoint reports each channel without returning secrets.
