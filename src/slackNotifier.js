"use strict";

const { ConfigError } = require("./errors");
const { StatusFormatter } = require("./statusFormatter");

/**
 * 監視結果から Slack Incoming Webhook の payload を生成する。
 *
 * 仕様:
 * - 失敗時はノイズを減らすため、失敗したバックアップ状態だけを含める。
 * - 成功通知が設定で有効な場合は、成功時にすべての状態を含める。
 * - Slack mention はアラート時だけ含める。
 */
class SlackPayloadBuilder {
  /**
   * @param {StatusFormatter} [statusFormatter] 個別バックアップ状態の整形器。
   */
  constructor(statusFormatter = new StatusFormatter()) {
    this.statusFormatter = statusFormatter;
  }

  /**
   * Slack Incoming Webhook 用の JSON payload を生成する。
   *
   * @param {object} result 集約済みの監視結果。
   * @param {object} slackConfig Slack 通知設定。
   * @returns {{text: string}} Slack payload。
   */
  build(result, slackConfig) {
    const target = `${result.serverName || "unknown-server"}/${result.databaseName || "unknown-database"}`;
    const heading = result.ok ? ":white_check_mark: Azure SQL backup check OK" : ":rotating_light: Azure SQL backup alert";
    const lines = [];

    if (slackConfig.mention && !result.ok) {
      lines.push(slackConfig.mention);
    }

    lines.push(heading);
    lines.push(`*Target:* ${target}`);
    lines.push(`*Checked at:* ${result.checkedAtUtc}`);

    if (result.error) {
      lines.push(`*Error:* ${result.error.name}: ${result.error.message}`);
    }

    const visibleStatuses = result.ok ? result.statuses : result.statuses.filter((status) => !status.ok);
    for (const status of visibleStatuses) {
      lines.push(`*${status.label}:* ${this.statusFormatter.describe(status)}`);
    }

    return {
      text: lines.join("\n"),
    };
  }
}

/**
 * Slack Incoming Webhook payload を HTTP で送信する。
 *
 * 仕様:
 * - payload の整形方法には関与しない。
 * - AbortController で設定されたタイムアウトを強制する。
 * - Slack が 2xx 以外を返した場合はエラーとして表面化する。
 */
class SlackWebhookClient {
  /**
   * @param {typeof fetch} [fetchClient=fetch] fetch 互換の HTTP クライアント。
   */
  constructor(fetchClient = fetch) {
    this.fetchClient = fetchClient;
  }

  /**
   * 1 件の payload を Slack に送信する。
   *
   * @param {string} webhookUrl Slack Incoming Webhook URL。
   * @param {object} payload Slack payload。
   * @param {number} timeoutMs リクエストタイムアウトミリ秒。
   * @returns {Promise<void>}
   * @throws {ConfigError} webhookUrl が空の場合。
   * @throws {Error} Slack が 2xx 以外を返した場合。
   */
  async post(webhookUrl, payload, timeoutMs) {
    if (!webhookUrl) {
      throw new ConfigError("SLACK_WEBHOOK_URL is required to send Slack notifications.");
    }

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const response = await this.fetchClient(webhookUrl, {
        method: "POST",
        headers: {
          "content-type": "application/json",
        },
        body: JSON.stringify(payload),
        signal: controller.signal,
      });

      if (!response.ok) {
        const body = await response.text();
        throw new Error(`Slack webhook returned HTTP ${response.status}: ${body}`);
      }
    } finally {
      clearTimeout(timeout);
    }
  }
}

/**
 * SlackPayloadBuilder の後方互換用関数ラッパー。
 *
 * @param {object} result 集約済みの監視結果。
 * @param {object} slackConfig Slack 通知設定。
 * @returns {{text: string}} Slack payload。
 */
function buildSlackPayload(result, slackConfig) {
  return new SlackPayloadBuilder().build(result, slackConfig);
}

/**
 * SlackWebhookClient の後方互換用関数ラッパー。
 *
 * @param {string} webhookUrl Slack Incoming Webhook URL。
 * @param {object} payload Slack payload。
 * @param {number} timeoutMs リクエストタイムアウトミリ秒。
 * @returns {Promise<void>}
 */
async function postSlack(webhookUrl, payload, timeoutMs) {
  return new SlackWebhookClient().post(webhookUrl, payload, timeoutMs);
}

module.exports = {
  SlackPayloadBuilder,
  SlackWebhookClient,
  buildSlackPayload,
  postSlack,
};
