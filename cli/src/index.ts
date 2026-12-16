#!/usr/bin/env node
import { readFileSync } from 'node:fs';
import { Command } from 'commander';

const packageJsonUrl = new URL('../package.json', import.meta.url);
const packageMetadata = JSON.parse(readFileSync(packageJsonUrl, 'utf8')) as {
  version: string;
};

const program = new Command();

program
  .name('envsync')
  .description('ConfigNexa CLI (Foundation Bootstrap - no product commands implemented)')
  .version(packageMetadata.version)
  .allowUnknownOption(false)
  .allowExcessArguments(false)
  .on('command:*', (operands: string[]) => {
    const commandName = operands[0] ?? '';
    process.stderr.write(`Error: unknown command '${commandName}'.\n`);
    process.stderr.write("Run 'envsync --help' to see available options.\n");
    process.exitCode = 1;
  });

program.argument('[command]').action((unknownCommand?: string) => {
  if (unknownCommand !== undefined) {
    process.stderr.write(`Error: unknown command '${unknownCommand}'.\n`);
    process.stderr.write("Run 'envsync --help' to see available options.\n");
    process.exitCode = 1;
    return;
  }
  program.outputHelp();
});

program.parse(process.argv);
