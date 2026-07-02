"use strict";

/**
 * 実行時設定の不正を表すエラー。
 *
 * 仕様:
 * - CLI はこのエラー種別を終了コード 2 に対応付ける。
 * - メッセージはログ出力して安全な内容とし、シークレットを含めてはならない。
 */
class ConfigError extends Error {
  /**
   * @param {string} message 人が読める設定エラーメッセージ。
   */
  constructor(message) {
    super(message);
    this.name = "ConfigError";
  }
}

module.exports = {
  ConfigError,
};
