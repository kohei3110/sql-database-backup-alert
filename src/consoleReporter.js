"use strict";

const { StatusFormatter } = require("./statusFormatter");

/**
 * 監視結果を人が読めるコンソール出力に変換する。
 *
 * 仕様:
 * - Container Apps Job のログに適したプレーンテキストを生成する。
 * - 疑似モードやクエリエラーの詳細がある場合は出力に含める。
 * - バックアップ状態ごとの整形は StatusFormatter に委譲する。
 */
class ConsoleReporter {
  /**
   * @param {StatusFormatter} [statusFormatter] 個別バックアップ状態の整形器。
   */
  constructor(statusFormatter = new StatusFormatter()) {
    this.statusFormatter = statusFormatter;
  }

  /**
   * 1 回の監視実行に対する複数行のコンソール要約を生成する。
   *
   * @param {object} result 集約済みの監視結果。
   * @returns {string} 複数行の要約。
   */
  buildSummary(result) {
    const target = `${result.serverName || "unknown-server"}/${result.databaseName || "unknown-database"}`;
    const lines = [
      `${result.ok ? "OK" : "ALERT"} Azure SQL backup history check for ${target}`,
      `Checked at: ${result.checkedAtUtc}`,
    ];

    if (result.simulated) {
      lines.push("Mode: simulated alert");
    }

    if (result.error) {
      lines.push(`Error: ${result.error.name}: ${result.error.message}`);
    }

    for (const status of result.statuses) {
      lines.push(`- ${this.statusFormatter.describe(status)}`);
    }

    return lines.join("\n");
  }
}

/**
 * ConsoleReporter の後方互換用関数ラッパー。
 *
 * @param {object} result 集約済みの監視結果。
 * @returns {string} 複数行の要約。
 */
function buildConsoleSummary(result) {
  return new ConsoleReporter().buildSummary(result);
}

module.exports = {
  ConsoleReporter,
  buildConsoleSummary,
};
