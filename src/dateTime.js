"use strict";

/**
 * データベースまたは JavaScript のタイムスタンプを ISO-8601 UTC 文字列に変換する。
 *
 * 仕様:
 * - nullish な値は null として扱い、バックアップ履歴がないことを明示する。
 * - Date 値は時点を変えずに文字列化する。
 * - それ以外の値は Date として解析してから文字列化する。
 *
 * @param {Date|string|number|null|undefined} value タイムスタンプとして扱う値。
 * @returns {string|null} ISO タイムスタンプまたは null。
 */
function formatTimestamp(value) {
  if (!value) {
    return null;
  }

  if (value instanceof Date) {
    return value.toISOString();
  }

  return new Date(value).toISOString();
}

module.exports = {
  formatTimestamp,
};
