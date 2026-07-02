"use strict";

const { buildBackupHistoryQuery } = require("./backupHistoryQuery");

/**
 * sys.dm_database_backups から Azure SQL Database のバックアップ履歴を読み取る Repository。
 *
 * 仕様:
 * - SQL Server 接続とパラメーター束縛だけを担当する。
 * - 鮮度評価やアラート判定は行わない。
 * - 取得の成否にかかわらず、毎回 connection pool を閉じる。
 */
class SqlBackupHistoryRepository {
  /**
   * @param {object} options コンストラクターオプション。
   * @param {object} [options.sqlClient=require("mssql")] mssql 互換クライアント。
   * @param {object} options.sqlConfig SQL 接続設定。
   * @param {string[]} options.backupTypes クエリ対象のバックアップ種別コード。
   */
  constructor({ sqlClient = require("mssql"), sqlConfig, backupTypes }) {
    this.sqlClient = sqlClient;
    this.sqlConfig = sqlConfig;
    this.backupTypes = backupTypes;
  }

  /**
   * 設定済みバックアップ種別ごとに、保持中の最新バックアップ行を取得する。
   *
   * @returns {Promise<Array<object>>} SQL クエリが返す DMV 行。
   */
  async fetchLatestBackups() {
    const pool = new this.sqlClient.ConnectionPool({
      server: this.sqlConfig.server,
      port: this.sqlConfig.port,
      database: this.sqlConfig.database,
      user: this.sqlConfig.user,
      password: this.sqlConfig.password,
      connectionTimeout: this.sqlConfig.connectionTimeoutMs,
      requestTimeout: this.sqlConfig.requestTimeoutMs,
      options: {
        encrypt: this.sqlConfig.encrypt,
        trustServerCertificate: this.sqlConfig.trustServerCertificate,
      },
    });

    await pool.connect();
    try {
      const request = pool.request();
      this.backupTypes.forEach((backupType, index) => {
        request.input(`backupType${index}`, this.sqlClient.Char(1), backupType);
      });

      const result = await request.query(buildBackupHistoryQuery(this.backupTypes));
      return result.recordset;
    } finally {
      await pool.close();
    }
  }
}

module.exports = {
  SqlBackupHistoryRepository,
};
