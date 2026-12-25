'use strict';

// How to run many generated programs of a language as one, and what each must
// print. Only the statements that print are replaced: show() records the value.
const { spawnSync } = require('node:child_process');

// Runs a command that asks for a version. Returns null when it can't run, like
// the "python3" of Windows that only opens a store.
function ask(command, args) {
  const { status, stdout, stderr } = spawnSync(command, args, { encoding: 'utf8' });
  return status === 0 ? `${stdout}${stderr}` : null;
}

// The first command of the list that has a new enough version.
function find(commands, args, pattern, minimum) {
  for (const command of commands) {
    const version = pattern.exec(ask(command, args) ?? '')?.slice(1).map(Number);
    if (version && (version[0] - minimum[0] || version[1] - minimum[1]) >= 0) return { command, version: version.join('.') };
  }
  return null;
}

// CI's machines name each Java in the environment. The newest comes first.
function javaCommands() {
  const homes = Object.entries(process.env)
    .map(([name, home]) => ({ number: Number(/^JAVA_HOME_(\d+)_X64$/.exec(name)?.[1]), home }))
    .filter(({ number }) => number)
    .sort((a, b) => b.number - a.number);
  return [...homes.map(({ home }) => `${home}/bin/java`), 'java'];
}

const between = (code, start, end) => code.slice(code.indexOf(start) + start.length, code.lastIndexOf(end));
const orEmpty = (values) => values.map((value) => value ?? '');

// For each language:
// - needs: the oldest version that works. locate() finds { command, version }.
// - join(programs): one program that prints a JSON list with { printed } or
//   { error } for each.
// - file and run(command, file, version): how to start it.
// - prints({ found, matches, replaced, parts, names, numbers }): what a program
//   shows when it finds the same as JavaScript.
const LANGUAGES = {
  python: {
    needs: 'Python 3.9',
    locate: () => find(['python3', 'python'], ['--version'], /Python (\d+)\.(\d+)/, [3, 9]),
    file: 'main.py',
    run: (command, file) => [command, ['-I', '-W', 'error', file]],
    join: (programs) => `import json, sys
results = []
for code in json.loads(${JSON.stringify(JSON.stringify(programs))}):
    printed = []
    try:
        exec(code, {"print": lambda *values: printed.append(values)})
        results.append({"printed": printed})
    except Exception as error:
        results.append({"error": f"{type(error).__name__}: {error}"})
sys.stdout.write(json.dumps(results))
`,
    prints({ found, matches, replaced, parts, labels }) {
      const named = labels.length > 0 && labels.every(Boolean);
      const groups = (match) => (named ? Object.fromEntries(labels.map((name, i) => [name, match[i + 1]])) : match.slice(1));
      return [[found], ...matches.map((match) => [match[0], groups(match)]), [replaced], [parts]];
    },
  },

  php: {
    needs: 'PHP 8.0',
    locate: () => find(['php'], ['--version'], /PHP (\d+)\.(\d+)/, [8, 0]),
    file: 'main.php',
    run: (command, file) => [command, ['-n', file]],
    join: (programs) => `<?php
$results = [];
$printed = [];
function show($value) {
    global $printed;
    // Named groups are there twice: also by their number.
    $printed[] = is_array($value) ? array_values(array_filter($value, 'is_int', ARRAY_FILTER_USE_KEY)) : $value;
}
set_error_handler(function ($kind, $message) { throw new ErrorException($message); });
${programs
  .map((code) => {
    const body = code.replace('<?php', '').replace(/^( *)(var_dump|print_r)\(/gm, '$1show(').replace('echo $replaced, "\\n";', 'show($replaced);');
    return `$printed = [];
try { (function () {${body}})(); $results[] = ['printed' => $printed]; }
catch (Throwable $error) { $results[] = ['error' => $error->getMessage()]; }
`;
  })
  .join('')}
echo json_encode($results, JSON_THROW_ON_ERROR | JSON_INVALID_UTF8_SUBSTITUTE);
`,
    prints: ({ found, matches, replaced, parts }) => [found, ...matches, replaced, parts],
  },

  java: {
    needs: 'Java 17',
    locate: () => find(javaCommands(), ['--version'], /(\d+)(?:\.(\d+))?/, [17, 0]),
    file: 'Main.java',
    run: (command, file) => [command, ['-Dfile.encoding=UTF-8', '-Dstdout.encoding=UTF-8', file]],
    join: (programs) => `import java.util.*;
import java.util.regex.*;

public class Main {
    static final StringBuilder out = new StringBuilder();
    static void show(Object value) {
        if (out.charAt(out.length() - 1) != '[') out.append(',');
        out.append('"');
        for (char unit : String.valueOf(value).toCharArray()) out.append(String.format("\\\\u%04x", (int) unit));
        out.append('"');
    }
    static void run(Runnable program) {
        int start = out.length();
        try {
            out.append("{\\"printed\\":[");
            program.run();
            out.append("]}");
        } catch (RuntimeException error) {
            out.setLength(start);
            out.append("{\\"error\\":[");
            show(error);
            out.append("]}");
        }
        out.append(',');
    }
${programs.map((code, i) => `    static void case${i}() {${between(code, 'public static void main(String[] args) {', '    }\n}').replaceAll('System.out.println(', 'show(')}}\n`).join('')}
    public static void main(String[] args) {
        out.append('[');
${programs.map((_, i) => `        run(Main::case${i});\n`).join('')}
        System.out.println(out + "null]");
    }
}
`,
    prints: ({ found, matches, replaced, parts }) => [
      String(found),
      ...matches.flatMap(([whole, ...groups]) => [whole, ...groups.map((group, i) => `  ${i + 1}: ${group}`)]),
      replaced,
      `[${parts.join(', ')}]`,
    ],
  },

  csharp: {
    needs: '.NET 8',
    locate: () => find(['dotnet'], ['--version'], /^(\d+)\.(\d+)/, [8, 0]),
    file: 'Program.cs',
    project: (version) => ({
      'main.csproj': `<Project Sdk="Microsoft.NET.Sdk"><PropertyGroup><OutputType>Exe</OutputType><TargetFramework>net${version}</TargetFramework><UseAppHost>false</UseAppHost></PropertyGroup></Project>\n`,
    }),
    run: (command) => [command, ['run', '-v', 'quiet']],
    join: (programs) => `using System;
using System.Collections.Generic;
using System.Linq;
using System.Text.RegularExpressions;

static class Program
{
    static List<string> printed = new();
    static readonly List<string> results = new();
    static string Quote(string value) => '"' + string.Concat(value.Select(unit => "\\\\u" + ((int)unit).ToString("x4"))) + '"';
    static void Show(object value) => printed.Add(Quote(value.ToString()));
    static void Run(Action program)
    {
        printed = new();
        try
        {
            program();
            results.Add("{\\"printed\\":[" + string.Join(",", printed) + "]}");
        }
        catch (Exception error)
        {
            results.Add("{\\"error\\":" + Quote(error.Message) + "}");
        }
    }
${programs.map((code, i) => `    static void Case${i}()\n    {\n${code.replace(/^using .*\n/gm, '').replaceAll('Console.WriteLine(', 'Show(')}    }\n`).join('')}
    static void Main()
    {
${programs.map((_, i) => `        Run(Case${i});\n`).join('')}
        Console.WriteLine("[" + string.Join(",", results) + "]");
    }
}
`,
    prints({ found, matches, replaced, parts, names, numbers }) {
      const lines = (match) => {
        const groups = new Map([[0, `  0: ${match[0]}`]]);
        numbers.forEach((number, i) => {
          // Groups of the same name are one group in C#.
          if (!groups.has(number) || match[i + 1] !== null) groups.set(number, `  ${names[i] ?? number}: ${match[i + 1] ?? ''}`);
        });
        return [...groups].sort(([a], [b]) => a - b).map(([, line]) => line);
      };
      return [found ? 'True' : 'False', ...matches.flatMap((match) => [match[0], ...lines(match)]), replaced, orEmpty(parts).join(' | ')];
    },
  },

  go: {
    needs: 'Go 1.22',
    locate: () => find(['go'], ['version'], /go(\d+)\.(\d+)/, [1, 22]),
    file: 'main.go',
    run: (command, file) => [command, ['run', file]],
    join: (programs) => `package main

import (
	"encoding/json"
	"fmt"
	"os"
	"regexp"
)

type result struct {
	Printed []any  \`json:"printed"\`
	Error   string \`json:"error,omitempty"\`
}

var printed []any

func show(value any) { printed = append(printed, value) }

func run(program func()) (r result) {
	printed = nil
	defer func() {
		if problem := recover(); problem != nil {
			r = result{Error: fmt.Sprint(problem)}
		}
	}()
	program()
	return result{Printed: printed}
}

${programs.map((code, i) => `func case${i}() {${between(code, 'func main() {', '}')}}\n`).join('').replace(/fmt\.(Println\(|Printf\("%q\\n", )/g, 'show(')}
func main() {
	json.NewEncoder(os.Stdout).Encode([]result{
${programs.map((_, i) => `		run(case${i}),\n`).join('')}	})
}
`,
    prints: ({ found, matches, replaced, parts }) => [found, ...matches.map(orEmpty), replaced, parts],
  },
};

module.exports = { LANGUAGES };
