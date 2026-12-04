"use strict";
const path = require("node:path");
const { homedir } = require("node:os");

module.exports = {
  icon: path.join(__dirname, "../static/Icon.png"),
  localConfig: path.join(homedir(), ".ergon.json"),
  preload: path.join(__dirname, "./browser.js"),
  style: path.join(__dirname, "./style"),
  trayIcon: path.join(__dirname, "../static/IconTray.png"),
};
