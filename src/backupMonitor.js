"use strict";

const { run } = require("./cli");

/**
 * このファイルが直接実行された場合に CLI を開始する。
 *
 * 仕様:
 * - プロセス終了コードは cli.run() の戻り値から設定する。
 * - モジュールとして require された場合は、実装モジュール群を再 export するだけにする。
 */
if (require.main === module) {
  run().then((exitCode) => {
    process.exitCode = exitCode;
  });
}

module.exports = {
  ...require("./backupHistoryEvaluator"),
  ...require("./backupHistoryQuery"),
  ...require("./backupMonitorService"),
  ...require("./cli"),
  ...require("./config"),
  ...require("./consoleReporter"),
  ...require("./constants"),
  ...require("./errors"),
  ...require("./simulatedBackupHistory"),
  ...require("./slackNotifier"),
  ...require("./sqlBackupHistoryRepository"),
  ...require("./statusFormatter"),
};
