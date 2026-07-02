"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");

const { BackupMonitorService } = require("../src/backupMonitorService");
const { loadConfig, normalizeSqlServer, parseBackupWindows, stripMatchingQuotes } = require("../src/config");
const { BackupHistoryEvaluator, evaluateBackupRows } = require("../src/backupHistoryEvaluator");
const { buildSimulatedAlertResult } = require("../src/simulatedBackupHistory");
const { SlackPayloadBuilder, buildSlackPayload } = require("../src/slackNotifier");

const {
  BACKUP_TYPE_LABELS,
} = require("../src/backupMonitor");

test("backupMonitor facade exports shared constants for compatibility", () => {
  assert.equal(BACKUP_TYPE_LABELS.L, "Transaction log");
});

test("parseBackupWindows accepts supported backup types", () => {
  assert.deepEqual(parseBackupWindows("d=11520, I=1800,L=60"), {
    D: 11520,
    I: 1800,
    L: 60,
  });
});

test("parseBackupWindows rejects unsupported backup types", () => {
  assert.throws(() => parseBackupWindows("X=10"), /Unsupported backup type/);
});

test("normalizeSqlServer strips tcp prefix and reads embedded port", () => {
  assert.deepEqual(normalizeSqlServer("tcp:example.database.windows.net,1444"), {
    server: "example.database.windows.net",
    port: 1444,
  });
});

test("stripMatchingQuotes removes shell-style surrounding quotes", () => {
  assert.equal(stripMatchingQuotes('"<!here>"'), "<!here>");
  assert.equal(stripMatchingQuotes("'<#alerts>'"), "<#alerts>");
  assert.equal(stripMatchingQuotes("<!here>"), "<!here>");
});

test("loadConfig strips surrounding quotes from Slack mention", () => {
  const config = loadConfig({
    SQL_SERVER: "example.database.windows.net",
    SQL_DATABASE: "appdb",
    SQL_USERNAME: "monitor",
    SQL_PASSWORD: "secret",
    SLACK_MENTION: '"<!here>"',
  });

  assert.equal(config.slack.mention, "<!here>");
});

test("loadConfig applies safe defaults", () => {
  const config = loadConfig({
    SQL_SERVER: "example.database.windows.net",
    SQL_DATABASE: "appdb",
    SQL_USERNAME: "monitor",
    SQL_PASSWORD: "secret",
  });

  assert.equal(config.sql.server, "example.database.windows.net");
  assert.equal(config.sql.port, 1433);
  assert.equal(config.sql.encrypt, true);
  assert.equal(config.sql.trustServerCertificate, false);
  assert.equal(config.simulateAlert, false);
  assert.equal(config.slack.printPayload, false);
  assert.deepEqual(config.backupWindowsMinutes, {
    D: 11520,
    I: 1800,
    L: 60,
  });
});

test("loadConfig enables simulated alert and Slack payload preview", () => {
  const config = loadConfig({
    SIMULATE_ALERT: "true",
    SLACK_PRINT_PAYLOAD: "true",
  });

  assert.equal(config.simulateAlert, true);
  assert.equal(config.sql.server, "simulated-server.database.windows.net");
  assert.equal(config.sql.database, "simulated-database");
  assert.equal(config.slack.printPayload, true);
});

test("evaluateBackupRows passes when all backups are within windows", () => {
  const rows = [
    {
      checked_at_utc: new Date("2026-07-02T00:00:00Z"),
      server_name: "server",
      database_name: "db",
      backup_type: "D",
      latest_finish_date: new Date("2026-07-01T00:00:00Z"),
      age_minutes: 1440,
    },
    {
      checked_at_utc: new Date("2026-07-02T00:00:00Z"),
      server_name: "server",
      database_name: "db",
      backup_type: "L",
      latest_finish_date: new Date("2026-07-01T23:45:00Z"),
      age_minutes: 15,
    },
  ];

  const result = evaluateBackupRows(rows, { D: 11520, L: 60 });
  assert.equal(result.ok, true);
  assert.equal(result.statuses.every((status) => status.ok), true);
});

test("BackupHistoryEvaluator builds error result without throwing", () => {
  const clock = () => new Date("2026-07-02T00:00:00.000Z");
  const evaluator = new BackupHistoryEvaluator({ L: 60 }, clock);
  const result = evaluator.buildErrorResult(new Error("connection failed"), {
    server: "server",
    database: "db",
  });

  assert.equal(result.ok, false);
  assert.equal(result.checkedAtUtc, "2026-07-02T00:00:00.000Z");
  assert.equal(result.error.message, "connection failed");
});

test("evaluateBackupRows fails when backup history is missing or stale", () => {
  const rows = [
    {
      checked_at_utc: new Date("2026-07-02T00:00:00Z"),
      server_name: "server",
      database_name: "db",
      backup_type: "L",
      latest_finish_date: new Date("2026-07-01T22:30:00Z"),
      age_minutes: 90,
    },
  ];

  const result = evaluateBackupRows(rows, { D: 11520, L: 60 });
  assert.equal(result.ok, false);
  assert.equal(result.statuses.find((status) => status.backupType === "D").reason, "missing_backup_history");
  assert.equal(result.statuses.find((status) => status.backupType === "L").reason, "backup_history_too_old");
});

test("buildSlackPayload includes only failed statuses on alert", () => {
  const result = {
    ok: false,
    checkedAtUtc: "2026-07-02T00:00:00.000Z",
    serverName: "server",
    databaseName: "db",
    statuses: [
      {
        backupType: "D",
        label: "Full",
        latestFinishUtc: "2026-07-01T00:00:00.000Z",
        ageMinutes: 1440,
        maxAgeMinutes: 11520,
        ok: true,
        reason: "within_window",
      },
      {
        backupType: "L",
        label: "Transaction log",
        latestFinishUtc: "2026-07-01T22:30:00.000Z",
        ageMinutes: 90,
        maxAgeMinutes: 60,
        ok: false,
        reason: "backup_history_too_old",
      },
    ],
  };

  const payload = buildSlackPayload(result, { mention: "<!here>" });
  assert.match(payload.text, /<!here>/);
  assert.match(payload.text, /Transaction log/);
  assert.doesNotMatch(payload.text, /\*Full:\*/);
});

test("SlackPayloadBuilder can be injected with a custom status formatter", () => {
  const builder = new SlackPayloadBuilder({
    describe(status) {
      return `custom:${status.backupType}`;
    },
  });
  const payload = builder.build(
    {
      ok: false,
      checkedAtUtc: "2026-07-02T00:00:00.000Z",
      serverName: "server",
      databaseName: "db",
      statuses: [
        {
          backupType: "L",
          label: "Transaction log",
          ok: false,
          reason: "backup_history_too_old",
        },
      ],
    },
    { mention: "" }
  );

  assert.match(payload.text, /custom:L/);
});

test("buildSimulatedAlertResult always creates failed statuses", () => {
  const result = buildSimulatedAlertResult({
    sql: {
      server: "server",
      database: "db",
    },
    backupWindowsMinutes: {
      D: 11520,
      L: 60,
    },
  });

  assert.equal(result.ok, false);
  assert.equal(result.simulated, true);
  assert.equal(result.statuses.length, 2);
  assert.equal(result.statuses.every((status) => !status.ok), true);
});

test("BackupMonitorService supports simulated mode without SQL repository", async () => {
  const config = loadConfig({
    SIMULATE_ALERT: "true",
    SLACK_PRINT_PAYLOAD: "true",
  });
  const logs = [];
  const errors = [];
  const service = new BackupMonitorService({
    config,
    backupHistoryRepository: null,
    evaluator: new BackupHistoryEvaluator(config.backupWindowsMinutes),
    slackWebhookClient: {
      async post() {
        throw new Error("Slack should not be called without webhook URL");
      },
    },
    output: {
      log(message) {
        logs.push(message);
      },
      error(message) {
        errors.push(message);
      },
    },
  });

  const exitCode = await service.run({ dryRun: false, json: false });

  assert.equal(exitCode, 1);
  assert.equal(errors.length, 0);
  assert.match(logs.join("\n"), /Slack payload preview/);
  assert.match(logs.join("\n"), /Mode: simulated alert/);
});
