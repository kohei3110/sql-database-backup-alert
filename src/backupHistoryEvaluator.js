"use strict";

const { BACKUP_TYPE_LABELS } = require("./constants");
const { formatTimestamp } = require("./dateTime");

/**
 * 最新バックアップ履歴行を設定済みの鮮度ウィンドウと照合して評価する。
 *
 * 仕様:
 * - 設定されたバックアップ種別ごとに必ず 1 件の状態を生成する。
 * - バックアップ履歴がない場合はアラートとする。
 * - バックアップ経過時間が設定上限を超えた場合はアラートとする。
 * - クエリ失敗は buildErrorResult でアラート形式の結果に変換する。
 */
class BackupHistoryEvaluator {
  /**
   * @param {Record<string, number>} backupWindowsMinutes 種別ごとの最大許容経過分数。
   * @param {() => Date} [clock] テストやエラー結果を決定的にするための時計。
   */
  constructor(backupWindowsMinutes, clock = () => new Date()) {
    this.backupWindowsMinutes = backupWindowsMinutes;
    this.clock = clock;
  }

  /**
   * DMV の行を評価する。
   *
   * @param {Array<object>} rows SqlBackupHistoryRepository が返す行。
   * @returns {object} バックアップ種別ごとの状態を含む監視結果。
   */
  evaluate(rows) {
    const rowByType = new Map(rows.map((row) => [row.backup_type, row]));
    const checkedAt = rows.length > 0 ? formatTimestamp(rows[0].checked_at_utc) : this.clock().toISOString();
    const serverName = rows.length > 0 ? rows[0].server_name : null;
    const databaseName = rows.length > 0 ? rows[0].database_name : null;

    const statuses = Object.entries(this.backupWindowsMinutes).map(([backupType, maxAgeMinutes]) => {
      const row = rowByType.get(backupType);
      const latestFinishUtc = row && row.latest_finish_date ? formatTimestamp(row.latest_finish_date) : null;
      const ageMinutes =
        row && row.age_minutes !== null && row.age_minutes !== undefined ? Number(row.age_minutes) : null;
      const ok = latestFinishUtc !== null && ageMinutes <= maxAgeMinutes;

      return {
        backupType,
        label: BACKUP_TYPE_LABELS[backupType],
        latestFinishUtc,
        ageMinutes: ageMinutes === null ? null : Number(ageMinutes.toFixed(1)),
        maxAgeMinutes,
        ok,
        reason: ok
          ? "within_window"
          : latestFinishUtc === null
            ? "missing_backup_history"
            : "backup_history_too_old",
      };
    });

    return {
      ok: statuses.every((status) => status.ok),
      checkedAtUtc: checkedAt,
      serverName,
      databaseName,
      statuses,
    };
  }

  /**
   * 予期しないクエリまたは接続エラーをアラート結果に変換する。
   *
   * @param {Error} error バックアップ履歴取得中に発生した失敗。
   * @param {{server: string, database: string}} target 対象データベースの識別情報。
   * @returns {object} エラー概要を含むアラート結果。
   */
  buildErrorResult(error, target) {
    return {
      ok: false,
      checkedAtUtc: this.clock().toISOString(),
      serverName: target.server,
      databaseName: target.database,
      error: {
        name: error.name || "Error",
        message: error.message || String(error),
      },
      statuses: [],
    };
  }
}

/**
 * クラスを直接生成せずに行を評価するための後方互換ヘルパー。
 *
 * @param {Array<object>} rows SqlBackupHistoryRepository が返す行。
 * @param {Record<string, number>} backupWindowsMinutes 種別ごとの最大許容経過分数。
 * @returns {object} 集約済みの監視結果。
 */
function evaluateBackupRows(rows, backupWindowsMinutes) {
  return new BackupHistoryEvaluator(backupWindowsMinutes).evaluate(rows);
}

/**
 * 設定全体からエラー結果を生成するための後方互換ヘルパー。
 *
 * @param {Error} error バックアップ履歴取得中に発生した失敗。
 * @param {object} config 実行時設定。
 * @returns {object} エラー概要を含むアラート結果。
 */
function buildErrorResult(error, config) {
  return new BackupHistoryEvaluator(config.backupWindowsMinutes).buildErrorResult(error, config.sql);
}

module.exports = {
  BackupHistoryEvaluator,
  buildErrorResult,
  evaluateBackupRows,
};
