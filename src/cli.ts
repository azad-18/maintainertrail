#!/usr/bin/env node
import { runCli } from "./cli-runner.js";

process.exitCode = runCli(process.argv.slice(2));
