"use strict";

/**
 * 1 件のバックアップ状態をコンソールおよび Slack 向けに整形する。
 *
 * 仕様:
 * - OK の状態では最新時刻、実測経過時間、許容時間を含める。
 * - 履歴なしと履歴が古い状態は別表現にする。
 * - Reporter に依存注入できるため、出力ポリシーを差し替えられる。
 */
class StatusFormatter {
  /**
   * 1 件のバックアップ状態を整形する。
   *
   * @param {object} status BackupHistoryEvaluator が返すバックアップ状態。
   * @returns {string} 人が読める状態行。
   */
  describe(status) {
    if (status.ok) {
      return `${status.label}: latest=${status.latestFinishUtc}, age=${status.ageMinutes}m <= ${status.maxAgeMinutes}m`;
    }

    if (status.reason === "missing_backup_history") {
      return `${status.label}: no retained backup history was found`;
    }

    return `${status.label}: latest=${status.latestFinishUtc}, age=${status.ageMinutes}m > ${status.maxAgeMinutes}m`;
  }
}

const defaultStatusFormatter = new StatusFormatter();

/**
 * StatusFormatter の後方互換用関数ラッパー。
 *
 * @param {object} status BackupHistoryEvaluator が返すバックアップ状態。
 * @returns {string} 人が読める状態行。
 */
function describeStatus(status) {
  return defaultStatusFormatter.describe(status);
}

module.exports = {
  StatusFormatter,
  describeStatus,
};
