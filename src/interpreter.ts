import {
  Assign,
  Binary,
  Call,
  Comma,
  Expr,
  Get,
  Grouping,
  Literal,
  Logical,
  Set,
  Super,
  Ternary,
  This,
  Unary,
  Variable,
  Visitor,
} from './expression';
import { RuntimeError } from './runtimeerror';
import { Token } from './token';
import { TokenType } from './token-type';
import { Lox } from './lox';
import {
  Stmt,
  StmtVisitor,
  Print,
  Expression,
  Var,
  Block,
  If,
  While,
  Function,
  Return,
} from './stmt';
import { Environment } from './environment';
import { Callable } from './callable';
import { LoxFunction } from './function';
import { Return as ReturnSignal } from './return';
export class Interpreter implements Visitor<Object>, StmtVisitor<void> {
  readonly globals: Environment = new Environment();
  private environment: Environment = this.globals;
  private readonly locals = new Map<Expr, number>();

  constructor() {
    const clock: Callable = {
      arity: () => 0,
      call: () => Date.now() / 1000,
      toString: () => '<native fn>',
    };
    this.globals.define('clock', clock);
  }


  visitBlockStmt(stmt: Block): void {
    this.executeBlock(stmt.statements, new Environment(this.environment));
  }

  visitExpressionStmt(stmt: Expression): void {
    this.evaluate(stmt.expression);
  }

  visitPrintStmt(stmt: Print): void {
    const value = this.evaluate(stmt.expression);
    console.log(this.stringify(value));
  }

  visitVariableStmt(stmt: Var): void {
    var value: Object = null;
    if (stmt.initializer !== null) {
      value = this.evaluate(stmt.initializer);
    }
    this.environment.define(stmt.name.lexeme, value);
  }

  visitIfStmt(stmt: If): void {
    const condition = this.evaluate(stmt.condition);
    if (this.isTruthy(condition)) {
      this.execute(stmt.thenBranch);
    } else if (stmt.elseBranch !== null) {
      this.execute(stmt.elseBranch);
    }
  }

  visitWhileStmt(stmt: While): void {
    while (this.isTruthy(this.evaluate(stmt.condition))) {
      this.execute(stmt.body);
    }

    return null;
  }

  visitFunctionStmt(stmt: Function): void {
    const func = new LoxFunction(stmt,this.environment);
    this.environment.define(stmt.name.lexeme, func);
  }

  visitReturnStmt(stmt: Return): void {
    let value: Object = null;
    if (stmt.value !== null) {
      value = this.evaluate(stmt.value);
    }

    throw new ReturnSignal(value);
  }

  visitLiteralExpr(expr: Literal): Object {
    return expr.value;
  }

  visitGroupingExpr(expr: Grouping): Object {
    return this.evaluate(expr.expression);
  }

  visitUnaryExpr(expr: Unary): Object {
    const right = this.evaluate(expr.right);
    switch (expr.operator.type) {
      case TokenType.MINUS:
        this.checkNumberOperand(expr.operator, right);
        return -(right as number);
      case TokenType.BANG:
        return !this.isTruthy(right);
    }

    return null;
  }

  visitBinaryExpr(expr: Binary): Object {
    const left = this.evaluate(expr.left);
    const right = this.evaluate(expr.right);

    switch (expr.operator.type) {
      case TokenType.MINUS:
        this.checkNumberOperands(expr.operator, left, right);
        return (left as number) - (right as number);
      case TokenType.PLUS:
        if (typeof left === 'number' && typeof right === 'number') {
          return (left as number) + (right as number);
        }
        if (typeof left === 'string' || typeof right === 'string') {
          return left.toString() + right.toString();
        }
        throw new RuntimeError(
          expr.operator,
          'Operands must be numbers or strings.',
        );
      case TokenType.SLASH:
        this.checkNumberOperands(expr.operator, left, right);
        return (left as number) / (right as number);
      case TokenType.STAR:
        this.checkNumberOperands(expr.operator, left, right);
        return (left as number) * (right as number);

      case TokenType.GREATER:
        this.checkNumberOrStringsOperands(expr.operator, left, right);
        return left > right;
      case TokenType.GREATER_EQUAL:
        this.checkNumberOrStringsOperands(expr.operator, left, right);
        return left >= right;
      case TokenType.LESS:
        this.checkNumberOrStringsOperands(expr.operator, left, right);
        return left < right;
      case TokenType.LESS_EQUAL:
        this.checkNumberOrStringsOperands(expr.operator, left, right);
        return left <= right;
      case TokenType.BANG_EQUAL:
        return !this.isEqual(left, right);
      case TokenType.EQUAL_EQUAL:
        return this.isEqual(left, right);
    }
  }

  visitAssignExpr(expr: Assign): Object {
    const value = this.evaluate(expr.value);
    const distance = this.locals.get(expr);
    if (distance === undefined) {
      this.globals.assign(expr.name, value);
    } else {
      this.environment.assignAt(distance, expr.name, value);
    }
    return value;
  }

  visitCallExpr(expr: Call): Object {
    const callee = this.evaluate(expr.callee);

    const args: Object[] = [];
    for (const arg of expr.args) {
      args.push(this.evaluate(arg));
    }

    if (
      callee === null ||
      (typeof callee !== 'object' && typeof callee !== 'function') ||
      typeof (callee as Callable).call !== 'function' ||
      typeof (callee as Callable).arity !== 'function'
    ) {
      throw new RuntimeError(
        expr.paren,
        'Can only call functions and classes.',
      );
    }

    const func = callee as Callable;

    if (args.length !== func.arity()) {
      throw new RuntimeError(
        expr.paren,
        `Expected ${func.arity()} arguments but got ${args.length}.`,
      );
    }

    return func.call(this, args);
  }

  visitGetExpr(expr: Get): Object {
    throw new Error('Method not implemented.');
  }

  visitSetExpr(expr: Set): Object {
    throw new Error('Method not implemented.');
  }

  visitThisExpr(expr: This): Object {
    throw new Error('Method not implemented.');
  }

  visitSuperExpr(expr: Super): Object {
    throw new Error('Method not implemented.');
  }

  visitLogicalExpr(expr: Logical): Object {
    const left = this.evaluate(expr.left);

    if (expr.operator.type === TokenType.AND) {
      return this.isTruthy(left) ? this.evaluate(expr.right) : left;
    }

    if (this.isTruthy(left)) {
      return left;
    }

    return this.evaluate(expr.right);
  }

  visitVariableExpr(expr: Variable): Object {
    const distance = this.locals.get(expr);
    if (distance === undefined) {
      return this.globals.get(expr.name);
    }
    return this.environment.getAt(distance, expr.name.lexeme);
  }

  resolve(expr: Expr, depth: number): void {
    this.locals.set(expr, depth);
  }

  visitCommaExpr(expr: Comma): Object {
    let value: Object = null;
    for (const expression of expr.expressions) {
      value = this.evaluate(expression);
    }
    return value;
  }

  visitTernaryExpr(expr: Ternary): Object {
    const condition = this.evaluate(expr.condition);
    if (this.isTruthy(condition)) {
      return this.evaluate(expr.thenBranch);
    } else {
      return this.evaluate(expr.elseBranch);
    }
  }

  private evaluate(expr: Expr): Object {
    return expr.accept(this);
  }
  // the falsy values are null and false, and zero
  private isTruthy(object: Object): boolean {
    if (object === null) return false;
    if (typeof object === 'number' && object === 0) return false;
    if (typeof object === 'boolean') return object as boolean;
    return true;
  }

  private isEqual(left: Object, right: Object): boolean {
    if (left === null && right === null) return true;
    if (left === null) return false;

    return left === right;
  }

  private checkNumberOperand(operator: Token, operand: Object) {
    if (typeof operand === 'number') return;
    throw new RuntimeError(operator, 'Operand must be a number.');
  }

  private checkNumberOperands(operator: Token, left: Object, right: Object) {
    if (typeof left === 'number' && typeof right === 'number') return;
    throw new RuntimeError(operator, 'Operands must be numbers.');
  }

  private checkNumberOrStringsOperands(
    operator: Token,
    left: Object,
    right: Object,
  ) {
    if (
      (typeof left === 'number' && typeof right === 'number') ||
      (typeof left === 'string' && typeof right === 'string')
    )
      return;
    throw new RuntimeError(
      operator,
      'Operands must be both numbers or both strings.',
    );
  }

  private stringify(object: Object): string {
    if (object === null) return 'nil';

    if (typeof object === 'number') {
      let text = object.toString();
      if (text.endsWith('.0')) {
        text = text.substring(0, text.length - 2);
      }
      return text;
    }
    return object.toString();
  }

  interpret(statements: Stmt[]): void {
    try {
      for (const statement of statements) {
        this.execute(statement);
      }
    } catch (error) {
      if (error instanceof RuntimeError) {
        Lox.runtimeError(error);
        return;
      }
      throw error;
    }
  }

  interpretRepl(statements: Stmt[]): void {
    try {
      for (const statement of statements) {
        if (statement instanceof Expression) {
          console.log(this.stringify(this.evaluate(statement.expression)));
        } else {
          this.execute(statement);
        }
      }
    } catch (error) {
      if (error instanceof RuntimeError) {
        Lox.runtimeError(error);
        return;
      }
      throw error;
    }
  }

  private execute(stmt: Stmt): void {
    stmt.accept(this);
  }

  executeBlock(statements: Stmt[], environment: Environment): void {
    const previous: Environment = this.environment;
    try {
      this.environment = environment;

      for (const statement of statements) {
        this.execute(statement);
      }
    } finally {
      this.environment = previous;
    }
  }
}
