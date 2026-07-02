"use strict";

const { BACKUP_TYPE_LABELS, DEFAULT_BACKUP_CHECK_WINDOWS } = require("./constants");
const { ConfigError } = require("./errors");

/**
 * 環境変数形式の真偽値を解析する。
 *
 * 仕様:
 * - 未設定または空文字の場合は、指定されたデフォルト値を返す。
 * - 一般的な true/false 表現は大文字小文字を区別せず受け付ける。
 * - それ以外の値は設定ミスとして扱い、ジョブを早期失敗させる。
 *
 * @param {unknown} value 解析対象の環境変数値。
 * @param {boolean} [defaultValue=false] 入力が空の場合に使う値。
 * @returns {boolean} 解析済みの真偽値。
 * @throws {ConfigError} 対応していない真偽値表現の場合。
 */
function parseBoolean(value, defaultValue = false) {
  if (value === undefined || value === null || value === "") {
    return defaultValue;
  }

  const normalized = String(value).trim().toLowerCase();
  if (["1", "true", "yes", "y", "on"].includes(normalized)) {
    return true;
  }
  if (["0", "false", "no", "n", "off"].includes(normalized)) {
    return false;
  }

  throw new ConfigError(`Invalid boolean value: ${value}`);
}

/**
 * 正の整数として扱う設定値を解析する。
 *
 * 仕様:
 * - 未設定または空文字の場合は、指定されたデフォルト値を返す。
 * - 0、負数、整数でない値、数値でない値は拒否する。
 *
 * @param {unknown} value 解析対象の環境変数値。
 * @param {string} name エラーメッセージに使う設定キー名。
 * @param {number} defaultValue 入力が空の場合に使う値。
 * @returns {number} 正の整数。
 * @throws {ConfigError} 正の整数として解釈できない場合。
 */
function parsePositiveInteger(value, name, defaultValue) {
  const rawValue = value === undefined || value === null || value === "" ? defaultValue : value;
  const parsed = Number.parseInt(String(rawValue), 10);
  if (!Number.isInteger(parsed) || parsed <= 0) {
    throw new ConfigError(`${name} must be a positive integer.`);
  }

  return parsed;
}

/**
 * バックアップ履歴の鮮度ポリシーを解析する。
 *
 * 仕様:
 * - 入力形式は TYPE=MINUTES をカンマ区切りにした文字列。
 * - 対応する種別は sys.dm_database_backups.backup_type に合わせた D、I、L。
 * - 分数は正の整数でなければならない。
 *
 * @param {string} [value=DEFAULT_BACKUP_CHECK_WINDOWS] 鮮度ポリシー文字列。
 * @returns {Record<string, number>} バックアップ種別ごとの最大許容経過分数。
 * @throws {ConfigError} ポリシーが空、または不正な項目を含む場合。
 */
function parseBackupWindows(value = DEFAULT_BACKUP_CHECK_WINDOWS) {
  const windows = {};
  const entries = String(value)
    .split(",")
    .map((entry) => entry.trim())
    .filter(Boolean);

  if (entries.length === 0) {
    throw new ConfigError("BACKUP_CHECK_WINDOWS must contain at least one backup type.");
  }

  for (const entry of entries) {
    const [rawType, rawMinutes, ...extraParts] = entry.split("=");
    const backupType = (rawType || "").trim().toUpperCase();
    const minutes = Number.parseInt((rawMinutes || "").trim(), 10);

    if (extraParts.length > 0 || !backupType || !rawMinutes) {
      throw new ConfigError(`Invalid BACKUP_CHECK_WINDOWS entry: ${entry}`);
    }
    if (!Object.prototype.hasOwnProperty.call(BACKUP_TYPE_LABELS, backupType)) {
      throw new ConfigError(`Unsupported backup type "${backupType}". Use D, I, or L.`);
    }
    if (!Number.isInteger(minutes) || minutes <= 0) {
      throw new ConfigError(`Backup window for ${backupType} must be a positive integer.`);
    }

    windows[backupType] = minutes;
  }

  return windows;
}

/**
 * 必須の環境変数を読み取る。
 *
 * 仕様:
 * - 値は trim してから返す。
 * - 未設定、null、undefined、空白のみの値は設定エラーとする。
 *
 * @param {Record<string, unknown>} env 環境変数オブジェクト。
 * @param {string} name 必須キー名。
 * @returns {string} trim 済みの値。
 * @throws {ConfigError} キーが非空値として設定されていない場合。
 */
function requireEnv(env, name) {
  const value = env[name];
  if (value === undefined || value === null || String(value).trim() === "") {
    throw new ConfigError(`${name} is required.`);
  }

  return String(value).trim();
}

/**
 * 値の前後にある対応する引用符を 1 組だけ取り除く。
 *
 * 仕様:
 * - Docker env-file では引用符が文字として渡される場合があるため正規化する。
 * - 対応するシングルクォートまたはダブルクォートの組だけを除去する。
 * - 内側の文字列は変更しない。
 *
 * @param {unknown} value 正規化対象の値。
 * @returns {string} trim 済み、かつ対応する引用符 1 組を除去した値。
 */
function stripMatchingQuotes(value) {
  const trimmed = String(value || "").trim();
  if (trimmed.length >= 2) {
    const first = trimmed[0];
    const last = trimmed[trimmed.length - 1];
    if ((first === "\"" && last === "\"") || (first === "'" && last === "'")) {
      return trimmed.slice(1, -1);
    }
  }

  return trimmed;
}

/**
 * Azure SQL Database のサーバー名とポート設定を正規化する。
 *
 * 仕様:
 * - 任意の tcp: プレフィックス付きサーバー名を受け付ける。
 * - server.database.windows.net,1433 のようなカンマ付きポート表記を受け付ける。
 * - サーバー名に埋め込まれたポートは SQL_PORT より優先する。
 *
 * @param {string} serverValue SQL_SERVER の値。
 * @param {unknown} portValue 任意の SQL_PORT の値。
 * @returns {{server: string, port: number}} 正規化済みのホスト名とポート。
 * @throws {ConfigError} サーバー名またはポートが不正な場合。
 */
function normalizeSqlServer(serverValue, portValue) {
  let server = serverValue.trim();
  if (server.toLowerCase().startsWith("tcp:")) {
    server = server.slice(4);
  }

  let port = portValue ? Number.parseInt(String(portValue), 10) : 1433;
  const commaIndex = server.lastIndexOf(",");
  if (commaIndex >= 0) {
    const embeddedPort = Number.parseInt(server.slice(commaIndex + 1), 10);
    if (!Number.isInteger(embeddedPort) || embeddedPort <= 0) {
      throw new ConfigError(`Invalid SQL_SERVER port in "${serverValue}".`);
    }

    server = server.slice(0, commaIndex);
    port = embeddedPort;
  }

  if (!server) {
    throw new ConfigError("SQL_SERVER is required.");
  }
  if (!Number.isInteger(port) || port <= 0) {
    throw new ConfigError("SQL_PORT must be a positive integer.");
  }

  return { server, port };
}

/**
 * 環境変数からアプリケーション全体の設定を組み立てる。
 *
 * 仕様:
 * - 現時点で対応する認証方式は SQL 認証のみ。
 * - 疑似モードでは SQL 接続値に安全なプレースホルダーを使う。
 * - 実接続モードでは SQL_SERVER、SQL_DATABASE、SQL_USERNAME、SQL_PASSWORD が必須。
 * - Slack は任意で、SLACK_WEBHOOK_URL が設定されている場合だけ通知する。
 *
 * @param {Record<string, unknown>} [env=process.env] 環境変数オブジェクト。
 * @returns {object} BackupMonitorService が利用する実行時設定。
 * @throws {ConfigError} 必須設定または型付き設定が不正な場合。
 */
function loadConfig(env = process.env) {
  const simulateAlert = parseBoolean(env.SIMULATE_ALERT, false);
  const sqlServer = simulateAlert ? env.SQL_SERVER || "simulated-server.database.windows.net" : requireEnv(env, "SQL_SERVER");
  const sqlDatabase = simulateAlert ? env.SQL_DATABASE || "simulated-database" : requireEnv(env, "SQL_DATABASE");
  const sqlUsername = simulateAlert ? env.SQL_USERNAME || "simulated-user" : requireEnv(env, "SQL_USERNAME");
  const sqlPassword = simulateAlert ? env.SQL_PASSWORD || "simulated-password" : requireEnv(env, "SQL_PASSWORD");
  const { server, port } = normalizeSqlServer(sqlServer, env.SQL_PORT);
  const authMode = (env.SQL_AUTH_MODE || "sql").trim().toLowerCase();

  if (authMode !== "sql") {
    throw new ConfigError("Only SQL_AUTH_MODE=sql is currently supported.");
  }

  return {
    sql: {
      server,
      port,
      database: sqlDatabase,
      user: sqlUsername,
      password: sqlPassword,
      encrypt: parseBoolean(env.SQL_ENCRYPT, true),
      trustServerCertificate: parseBoolean(env.SQL_TRUST_SERVER_CERTIFICATE, false),
      connectionTimeoutMs: parsePositiveInteger(
        env.SQL_CONNECTION_TIMEOUT_MS,
        "SQL_CONNECTION_TIMEOUT_MS",
        15000
      ),
      requestTimeoutMs: parsePositiveInteger(env.SQL_REQUEST_TIMEOUT_MS, "SQL_REQUEST_TIMEOUT_MS", 30000),
    },
    backupWindowsMinutes: parseBackupWindows(env.BACKUP_CHECK_WINDOWS || DEFAULT_BACKUP_CHECK_WINDOWS),
    simulateAlert,
    slack: {
      webhookUrl: env.SLACK_WEBHOOK_URL ? String(env.SLACK_WEBHOOK_URL).trim() : "",
      mention: env.SLACK_MENTION ? stripMatchingQuotes(env.SLACK_MENTION) : "",
      notifyOnSuccess: parseBoolean(env.SLACK_NOTIFY_ON_SUCCESS, false),
      printPayload: parseBoolean(env.SLACK_PRINT_PAYLOAD, false),
      timeoutMs: parsePositiveInteger(env.SLACK_TIMEOUT_MS, "SLACK_TIMEOUT_MS", 10000),
    },
  };
}

module.exports = {
  loadConfig,
  normalizeSqlServer,
  parseBackupWindows,
  parseBoolean,
  parsePositiveInteger,
  requireEnv,
  stripMatchingQuotes,
};
