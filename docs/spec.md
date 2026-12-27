# tslox language specification

Script files use the `.lox` extension. you can build the script with `pnpm build`, then run with `pnpm start file.lox` or start the REPL with `pnpm start`.

## Sample program

```lox
fun fib(n) {
  if (n < 2) return n;
  return fib(n - 1) + fib(n - 2);
}

for (var i = 0; i < 8; i = i + 1) {
  print "fib(" + i + ") = " + fib(i);
}
```

Output:

```text
fib(0) = 0
fib(1) = 1
fib(2) = 1
fib(3) = 2
fib(4) = 3
fib(5) = 5
fib(6) = 8
fib(7) = 13
```

## Tokens and literals

case-sensitive, identifiers use ASCII letters, digits, and `_`, and cannot start with a digit.

spaces, tabs, carriage returns, and newlines separate tokens.

- `//` oneline comments.
- `/* ... */` multiline comments. An unterminated block comment is a syntax error.
- Keywords: `and`, `class`, `else`, `false`, `for`, `fun`, `if`, `nil`, `or`, `print`, `return`, `super`, `this`, `true`, `var`, `while`, `class`, `this`, `and`, `super`
- Number literals match `[0-9]+(\.[0-9]+)?` and hold IEEE 754 double-precision values. Leading-dot, exponent, and hexadecimal forms do not exist.
- String literals use `"` delimiters. They can contain newlines and have no escape sequences. An unterminated string is a syntax error.
- Semicolons end variable declarations, `print`, `return`, and expression statements. They do not follow blocks or the `if`, `while`, `for`, and `fun` headers.

## Values

A value is one of:

- `nil`
- a boolean: `true` or `false`
- a double-precision number
- a string
- a user-defined function
- a native function

`nil`, `false`, and `0` are false. Every other value is true, including `""`, negative numbers, functions, and `NaN`. Conditions in `if`, `while`, `for`, `?:`, `!`, `and`, and `or` test truthiness.

Equality with `==` and `!=` works on all values. Different types are never equal. Numbers and strings compare by value, functions compare by identity, and `nil` equals only `nil`. So `1 == 1.0` is true and `0 == false` is false.

## Variables and scope

`var name;` declares a variable with value `nil`. `var name = expression;` declares it with the expression value.

Assignment is an expression: `target = value`. The target must be a variable name. Assignment is right-associative and returns the assigned value, so `a = b = 1` works. Assigning to an undeclared name is a runtime error.

Braces create a lexical scope. Inner declarations can shadow outer ones. Declarations take effect when they run and are not hoisted.

- Declaring the same name twice in one block is a semantic error.
- Reading a local variable in its own initializer is a semantic error.
- Re-declaring a name at top level replaces the existing global.
- Reading an undeclared name is a runtime error.

```lox
var label = "outside";
{
  var label = "inside";
  print label; // inside
}
print label; // outside
```

## Expressions

Operators, from lowest to highest precedence:

1. `,` evaluates operands left to right and returns the last value.
2. `=` assigns a variable. Right-associative.
3. `condition ? a : b` evaluates only the chosen branch. The else branch is right-associative.
4. `or` returns the left value if truthy, otherwise the right value.
5. `and` returns the left value if falsy, otherwise the right value.
6. `==` and `!=`.
7. `<`, `<=`, `>`, and `>=`.
8. `+` and `-`.
9. `*` and `/`.
10. Unary `-` and `!`.
11. Function calls `f(...)`.
12. Literals, variable names, and `( ... )`.

Details:

- `and` and `or` evaluate the right side only when needed.
- `+` adds two numbers. If either operand is a string, it concatenates after converting numbers and booleans to text. A string plus `nil` is a runtime error.
- `-`, `*`, and `/` require numbers. Division by zero produces `Infinity`.
- `<`, `<=`, `>`, and `>=` require two numbers or two strings. Mixed types are a runtime error. Strings compare lexicographically.
- Unary `-` requires a number. Unary `!` returns a boolean from truthiness.
- The comma expression is not allowed as a bare call argument; parentheses make it one argument.
- The condition and then branch of `?:` are parsed above assignment. Wrap an assignment or another ternary in parentheses when it is in the then branch.
- A call needs a function value and exactly its declared number of arguments.

## Statements and control flow

- `expression;` evaluates and discards the value.
- `{ ... }` runs declarations and statements in a new scope.
- `print expression;` writes one formatted value and a newline.
- `if (condition) statement` and `if (condition) statement else statement` choose by truthiness. An `else` binds to the nearest `if`.
- `while (condition) statement` repeats while the condition is truthy.
- `for (init; condition; increment) statement` loops. All three clauses are optional. The initializer can be a `var` declaration, an expression statement, or empty. An omitted condition is always true. Variable declarations in the initializer are scoped to the loop. Each iteration runs the body in a fresh scope.
- `fun name(parameters) { body }` declares a function.
- `return;` and `return expression;` leave the current function.

`for` works like this form:

```lox
{
  init;
  while (condition) {
    body;
    increment;
  }
}
```

There is no `break` or `continue`.

## Functions and closures

A function can be declared at top level or inside a block. It has up to 255 parameters. Duplicate parameter names are a semantic error. A function must exist before it is called.

Functions are values, so they can be stored in variables, passed as arguments, and returned from other functions. They capture their surrounding scope, and closures observe changes made through other references to the same variable.

`return expression;` yields its value, while `return;` and reaching the end of the body yield `nil`. Anonymous functions do not exist. Top-level `return` is not supported. Deep recursion can overflow the JavaScript stack; the playground reports that as an error.

## Built-in function and printing

`clock()` is the only built-in function. It takes no arguments and returns seconds since January 1, 1970 as a number.

`print` writes values as follows:

- `nil` becomes `nil`.
- Booleans become `true` or `false`.
- Numbers use base 10 with a trailing `.0` removed. `10.0` prints as `10`.
- Strings print without quotes.
- Functions print as `<fn name>`, and `clock` prints as `<native fn>`.

The REPL echoes the value of an expression statement. Script mode does not echo expressions and only shows `print` output.

## Grammar

```ebnf
program        ::= declaration* EOF
declaration    ::= varDecl | funDecl | statement
varDecl        ::= "var" IDENTIFIER ( "=" expression )? ";"
funDecl        ::= "fun" IDENTIFIER "(" parameters? ")" block
parameters     ::= IDENTIFIER ( "," IDENTIFIER )*

statement      ::= printStmt | block | ifStmt | whileStmt
                 | forStmt | returnStmt | exprStmt
printStmt      ::= "print" expression ";"
block          ::= "{" declaration* "}"
ifStmt         ::= "if" "(" expression ")" statement ( "else" statement )?
whileStmt      ::= "while" "(" expression ")" statement
forStmt        ::= "for" "(" ( varDecl | exprStmt | ";" )
                   expression? ";" expression? ")" statement
returnStmt     ::= "return" expression? ";"
exprStmt       ::= expression ";"

expression     ::= comma
comma          ::= assignment ( "," assignment )*
assignment     ::= ternary ( "=" assignment )?
ternary        ::= or ( "?" or ":" ternary )?
or             ::= and ( "or" and )*
and            ::= equality ( "and" equality )*
equality       ::= comparison ( ( "==" | "!=" ) comparison )*
comparison     ::= term ( ( "<" | "<=" | ">" | ">=" ) term )*
term           ::= factor ( ( "+" | "-" ) factor )*
factor         ::= unary ( ( "*" | "/" ) unary )*
unary          ::= ( "!" | "-" ) unary | call
call           ::= primary ( "(" arguments? ")" )*
arguments      ::= assignment ( "," assignment )*
primary        ::= NUMBER | STRING | "true" | "false" | "nil"
                 | IDENTIFIER | "(" expression ")"
```

## Errors

The scanner and parser report syntax errors, and the resolver reports semantic errors, before execution. If any syntax or semantic error is reported, no code runs and the CLI exits with status 65.

```text
[line 3] Error at 'x': Expect expression.
[line 4] Error at end: Expect ')' after if condition.
[line 5] Error: Unterminated string.
```

Semantic errors also use line numbers:

```text
[line 2] Error at 'x': Already a variable with this name in this scope.
[line 3] Error at 'x': Can't read local variable in its own initializer.
```

A runtime error stops execution at the failing statement. Output printed earlier stays visible. The CLI writes the message and line to stderr and exits with status 70.

```text
Operands must be numbers.
[line 7]
```

Common runtime errors are undefined variables, invalid operand types, calling a non-function, and a wrong argument count.

Other CLI exit codes are 64 for wrong usage and 66 when the file cannot be read.
