// Short descriptions of commands, for showing which keys can come next.
import * as allCommands from "./all_commands.js";

// Returns { name: description }.
export function getCommandLabels(names) {
  return Object.fromEntries(
    names.map((name) => [
      name,
      allCommands.list.find((command) => command.name === name)?.desc ?? name,
    ]),
  );
}
