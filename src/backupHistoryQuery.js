"use strict";

/**
 * 種別ごとの最新の保持中バックアップを取得する DMV クエリを組み立てる。
 *
 * 仕様:
 * - DB_NAME() でスコープを絞り、接続中のデータベースだけを評価する。
 * - バックアップ種別は backupType0..N という SQL パラメーターとして渡す。
 * - バックアップが存在しない場合でも、期待する種別ごとに 1 行返る。
 *
 * @param {string[]} backupTypes チェック対象のバックアップ種別コード。
 * @returns {string} パラメーター化された T-SQL クエリ文字列。
 */
function buildBackupHistoryQuery(backupTypes) {
  const valueRows = backupTypes.map((_, index) => `(@backupType${index})`).join(",");

  return `
WITH expected(backup_type) AS (
    SELECT backup_type
    FROM (VALUES ${valueRows}) AS v(backup_type)
),
latest AS (
    SELECT
        b.backup_type,
        MAX(b.backup_finish_date) AS latest_finish_date
    FROM sys.dm_database_backups AS b
    INNER JOIN expected AS e
        ON e.backup_type = b.backup_type
    WHERE
        b.in_retention = 1
        AND b.logical_database_name = DB_NAME()
    GROUP BY b.backup_type
)
SELECT
    SYSUTCDATETIME() AS checked_at_utc,
    CAST(SERVERPROPERTY('ServerName') AS nvarchar(128)) AS server_name,
    DB_NAME() AS database_name,
    e.backup_type,
    l.latest_finish_date,
    CASE
        WHEN l.latest_finish_date IS NULL THEN NULL
        ELSE DATEDIFF(second, l.latest_finish_date, SYSUTCDATETIME()) / 60.0
    END AS age_minutes
FROM expected AS e
LEFT JOIN latest AS l
    ON l.backup_type = e.backup_type
ORDER BY e.backup_type;
`;
}

module.exports = {
  buildBackupHistoryQuery,
};
