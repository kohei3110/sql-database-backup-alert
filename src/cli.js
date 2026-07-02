"use strict";

const { loadConfig } = require("./config");
const { createBackupMonitorService } = require("./backupMonitorService");

/**
 * 対応している CLI フラグを解析する。
 *
 * 仕様:
 * - --dry-run は Slack webhook 送信を抑止する。
 * - --json は監視結果を JSON として stdout に出力する。
 * - 未知のフラグは、ジョブ実行を単純に保つため無視する。
 *
 * @param {string[]} argv node とスクリプトパスを除いた CLI 引数。
 * @returns {{dryRun: boolean, json: boolean}} 解析済みオプション。
 */
function parseArgs(argv) {
  return {
    dryRun: argv.includes("--dry-run"),
    json: argv.includes("--json"),
  };
}

/**
 * 設定読み込みに失敗した場合に出力する JSON 結果を生成する。
 *
 * 仕様:
 * - BackupMonitorService が存在する前の段階で使う。
 * - 自動化が一貫して解析できるよう、通常の監視結果と同じ形にする。
 *
 * @param {Error} error 設定エラー。
 * @param {() => Date} [clock] 結果の時刻に使う時計。
 * @returns {object} エラー形式の監視結果。
 */
function buildConfigErrorResult(error, clock = () => new Date()) {
  return {
    ok: false,
    checkedAtUtc: clock().toISOString(),
    error: {
      name: error.name || "Error",
      message: error.message || String(error),
    },
    statuses: [],
  };
}

/**
 * Node プロセスとテストから利用する CLI の起点。
 *
 * 仕様:
 * - 設定エラー時は 2 を返す。
 * - 実際の監視処理は BackupMonitorService に委譲する。
 * - 本番コードを変更せずにテストできるよう、依存関係の上書きを受け付ける。
 *
 * @param {string[]} [argv=process.argv.slice(2)] CLI 引数。
 * @param {Record<string, unknown>} [env=process.env] 環境変数オブジェクト。
 * @param {object} [dependencies={}] 任意の依存関係上書き。
 * @returns {Promise<number>} プロセス終了コード。
 */
async function run(argv = process.argv.slice(2), env = process.env, dependencies = {}) {
  const args = parseArgs(argv);
  const output = dependencies.output || console;
  let config;

  try {
    config = loadConfig(env);
  } catch (error) {
    if (args.json) {
      output.log(JSON.stringify(buildConfigErrorResult(error), null, 2));
    } else {
      output.error(`${error.name || "Error"}: ${error.message || String(error)}`);
    }

    return 2;
  }

  const service = createBackupMonitorService(config, {
    ...dependencies,
    output,
  });
  return service.run(args);
}

module.exports = {
  buildConfigErrorResult,
  parseArgs,
  run,
};
