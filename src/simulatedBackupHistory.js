"use strict";

const { BACKUP_TYPE_LABELS } = require("./constants");

/**
 * Azure SQL Database に接続せず、決定的なアラート形式の結果を生成する。
 *
 * 仕様:
 * - 実インフラがないローカル、CI、Container Apps Job のスモークテストで使う。
 * - 最初に設定されたバックアップ種別は履歴なしとして扱う。
 * - 残りの設定済み種別は許容時間を 15 分超過した状態として扱う。
 *
 * @param {object} config 実行時設定。
 * @param {() => Date} [clock] 疑似結果の時刻に使う時計。
 * @returns {object} simulated=true を持つアラート結果。
 */
function buildSimulatedAlertResult(config, clock = () => new Date()) {
  const checkedAt = clock();
  const statuses = Object.entries(config.backupWindowsMinutes).map(([backupType, maxAgeMinutes], index) => {
    if (index === 0) {
      return {
        backupType,
        label: BACKUP_TYPE_LABELS[backupType],
        latestFinishUtc: null,
        ageMinutes: null,
        maxAgeMinutes,
        ok: false,
        reason: "missing_backup_history",
      };
    }

    const ageMinutes = maxAgeMinutes + 15;
    return {
      backupType,
      label: BACKUP_TYPE_LABELS[backupType],
      latestFinishUtc: new Date(checkedAt.getTime() - ageMinutes * 60 * 1000).toISOString(),
      ageMinutes,
      maxAgeMinutes,
      ok: false,
      reason: "backup_history_too_old",
    };
  });

  return {
    ok: false,
    checkedAtUtc: checkedAt.toISOString(),
    serverName: config.sql.server,
    databaseName: config.sql.database,
    simulated: true,
    statuses,
  };
}

module.exports = {
  buildSimulatedAlertResult,
};
