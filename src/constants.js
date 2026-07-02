"use strict";

const BACKUP_TYPE_LABELS = {
  D: "Full",
  I: "Differential",
  L: "Transaction log",
};

const DEFAULT_BACKUP_CHECK_WINDOWS = "D=11520,I=1800,L=60";

module.exports = {
  BACKUP_TYPE_LABELS,
  DEFAULT_BACKUP_CHECK_WINDOWS,
};
