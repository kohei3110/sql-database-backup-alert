"use strict";

const { BackupHistoryEvaluator } = require("./backupHistoryEvaluator");
const { ConsoleReporter } = require("./consoleReporter");
const { buildSimulatedAlertResult } = require("./simulatedBackupHistory");
const { SlackPayloadBuilder, SlackWebhookClient } = require("./slackNotifier");
const { SqlBackupHistoryRepository } = require("./sqlBackupHistoryRepository");

/**
 * 1 回分のバックアップ監視実行をオーケストレーションする。
 *
 * 仕様:
 * - データ取得、評価、レポート出力、通知を調整する。
 * - コンストラクター経由で渡された抽象に依存し、インフラ実装を差し替え可能にする。
 * - プロセス互換の終了コードとして、正常時 0、アラートまたはクエリ失敗時 1 を返す。
 */
class BackupMonitorService {
  /**
   * @param {object} dependencies サービス依存関係。
   * @param {object} dependencies.config 実行時設定。
   * @param {object|null} dependencies.backupHistoryRepository fetchLatestBackups() を持つ Repository。
   * @param {BackupHistoryEvaluator} dependencies.evaluator バックアップ履歴評価器。
   * @param {Function} [dependencies.simulatedResultFactory] 疑似結果生成関数。
   * @param {SlackPayloadBuilder} [dependencies.slackPayloadBuilder] Slack payload 生成器。
   * @param {SlackWebhookClient} [dependencies.slackWebhookClient] Slack HTTP クライアント。
   * @param {ConsoleReporter} [dependencies.consoleReporter] コンソール出力生成器。
   * @param {Console} [dependencies.output=console] console 互換の出力先。
   */
  constructor({
    config,
    backupHistoryRepository,
    evaluator,
    simulatedResultFactory = buildSimulatedAlertResult,
    slackPayloadBuilder = new SlackPayloadBuilder(),
    slackWebhookClient = new SlackWebhookClient(),
    consoleReporter = new ConsoleReporter(),
    output = console,
  }) {
    this.config = config;
    this.backupHistoryRepository = backupHistoryRepository;
    this.evaluator = evaluator;
    this.simulatedResultFactory = simulatedResultFactory;
    this.slackPayloadBuilder = slackPayloadBuilder;
    this.slackWebhookClient = slackWebhookClient;
    this.consoleReporter = consoleReporter;
    this.output = output;
  }

  /**
   * 現在の実行に対する監視結果を生成する。
   *
   * @returns {Promise<object>} 集約済みの監視結果。
   */
  async evaluateBackups() {
    if (this.config.simulateAlert) {
      return this.simulatedResultFactory(this.config);
    }

    try {
      const rows = await this.backupHistoryRepository.fetchLatestBackups();
      return this.evaluator.evaluate(rows);
    } catch (error) {
      return this.evaluator.buildErrorResult(error, this.config.sql);
    }
  }

  /**
   * 1 回の監視実行について、レポート出力と任意の Slack 通知を行う。
   *
   * @param {{dryRun: boolean, json: boolean}} options CLI 実行オプション。
   * @returns {Promise<number>} プロセス終了コード。
   */
  async run(options) {
    const result = await this.evaluateBackups();
    const slackPayload = this.slackPayloadBuilder.build(result, this.config.slack);
    const shouldPrintSlackPayload = this.config.slack.printPayload && (!result.ok || this.config.slack.notifyOnSuccess);
    const shouldNotifySlack =
      !options.dryRun && this.config.slack.webhookUrl && (!result.ok || this.config.slack.notifyOnSuccess);

    if (shouldPrintSlackPayload) {
      const print = options.json ? this.output.error : this.output.log;
      print("Slack payload preview:");
      print(JSON.stringify(slackPayload, null, 2));
    }

    if (shouldNotifySlack) {
      try {
        await this.slackWebhookClient.post(this.config.slack.webhookUrl, slackPayload, this.config.slack.timeoutMs);
      } catch (error) {
        this.output.error(`Failed to send Slack notification: ${error.message || String(error)}`);
      }
    }

    if (options.json) {
      this.output.log(JSON.stringify(result, null, 2));
    } else {
      this.output.log(this.consoleReporter.buildSummary(result));
      if (options.dryRun && (!result.ok || this.config.slack.notifyOnSuccess)) {
        this.output.log("Dry run: Slack notification was not sent.");
      }
    }

    return result.ok ? 0 : 1;
  }
}

/**
 * BackupMonitorService に本番用依存関係を配線する Factory。
 *
 * 仕様:
 * - 実接続モードでは SQL Repository を生成する。
 * - 疑似モードでは SQL インフラを生成しない。
 * - テスト呼び出し元は dependencies 引数で任意の依存関係を上書きできる。
 *
 * @param {object} config 実行時設定。
 * @param {object} [dependencies={}] 任意の依存関係上書き。
 * @returns {BackupMonitorService} 設定済みサービスインスタンス。
 */
function createBackupMonitorService(config, dependencies = {}) {
  const backupTypes = Object.keys(config.backupWindowsMinutes);
  const evaluator = dependencies.evaluator || new BackupHistoryEvaluator(config.backupWindowsMinutes);
  const backupHistoryRepository =
    dependencies.backupHistoryRepository ||
    (config.simulateAlert
      ? null
      : new SqlBackupHistoryRepository({
          sqlConfig: config.sql,
          backupTypes,
          sqlClient: dependencies.sqlClient,
        }));

  return new BackupMonitorService({
    config,
    backupHistoryRepository,
    evaluator,
    simulatedResultFactory: dependencies.simulatedResultFactory,
    slackPayloadBuilder: dependencies.slackPayloadBuilder,
    slackWebhookClient: dependencies.slackWebhookClient,
    consoleReporter: dependencies.consoleReporter,
    output: dependencies.output,
  });
}

module.exports = {
  BackupMonitorService,
  createBackupMonitorService,
};
