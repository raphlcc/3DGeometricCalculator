import { Token } from "./automata/token.interface";
import { MathObject } from "../math/math-object";
import Grammar, { END_MARKER, EPSILON, NonTerminal, Terminal } from "./grammar";
import { Symbol, Production } from "./grammar";

type Item = {
  production: Production;
  dotPosition: number;
  lookahead: Terminal;
};

type State = {
  id: number;
  items: Item[];
  goto: Map<Symbol, number>;
};

type Shift = {
  kind: "shift";
  state: number;
};

type Reduce = {
  kind: "reduce";
  production: Production;
};

type Accept = {
  kind: "accept";
};

type Action = Shift | Reduce | Accept;

type StackNode = {
  state: number;
  value?: Token | MathObject;
};

class Parser {
  private stack: StackNode[];

  private grammar: Grammar;
  private firstProduction: Production;

  private actions: Map<string, Action> = new Map<string, Action>();
  private goto: Map<string, number> = new Map<string, number>();

  constructor(grammar: Grammar) {
    this.grammar = grammar;
    this.firstProduction = {
      left: {
        name: "S'",
        kind: "non-terminal",
      },
      right: [grammar.startSymbol],
      reduce: () => { },
    };
    this.firstProduction.left.produtions = [this.firstProduction];

    const firstState = { state: 0 };
    this.stack = [firstState];

    const automaton = this.buildCanonicalSetsAutomaton();
    this.buildActionsTable(automaton);
    this.buildGotoTable(automaton);
  }

  public parse(tokens: Token[]): void {
    let currAction: Action | undefined;

    const endToken: Token = {
      name: "end-marker",
      substring: "",
      size: 0,
    };
    tokens.push(endToken);

    do {
      const token = tokens[0];
      const top = this.stack[this.stack.length - 1];

      currAction = this.actions.get(`${top?.state}#${token?.name}`);

      if (!currAction) {
        throw new Error(
          `There is no action to key ${top?.state}#${token?.name}.`,
        );
      }

      if (currAction?.kind === "shift") {
        tokens.shift();

        const nextState = {
          state: currAction.state,
          value: token,
        };

        this.stack.push(nextState);
        continue;
      }

      if (currAction?.kind === "reduce") {
        const removedStates = this.stack.splice(
          -currAction.production.right.length,
        );
        const mathObjects = removedStates.map((stackNode) => stackNode.value);
        const astNode = currAction.production.reduce(mathObjects);

        const newTop = this.stack[this.stack.length - 1];

        const newStateId = this.goto.get(
          `${newTop?.state}#${currAction.production.left.name}`,
        );

        const stackNode: StackNode = {
          state: newStateId!,
          value: astNode,
        };
        this.stack.push(stackNode);

        continue;
      }

      if (currAction?.kind === "accept") {
        break;
      }

      throw new Error("TODO: organize errors");
    } while (true);
  }

  private buildGotoTable(automaton: State[]): void {
    for (const state of automaton) {
      state.goto.forEach((goal, key) => {
        this.goto.set(`${state.id}#${key.name}`, goal);
      });
    }
  }

  private buildActionsTable(automaton: State[]): void {
    for (const state of automaton) {
      for (const item of state.items) {
        if (
          item.production === this.firstProduction &&
          !item.production.right[item.dotPosition]
        ) {
          const action: Accept = { kind: "accept" };
          this.actions.set(`${state.id}#${END_MARKER.name}`, action);
          continue;
        }

        const afterDot = item.production.right[item.dotPosition];

        if (!afterDot) {
          const follow = this.follow(item.production.left);

          const action: Action = {
            kind: "reduce",
            production: item.production,
          };

          follow.forEach((terminal) => {
            this.actions.set(`${state.id}#${terminal.name}`, action);
          });

          continue;
        }

        if (afterDot.kind === "non-terminal") {
          continue;
        }

        const neighbour = state.goto.get(afterDot);

        if (!neighbour) {
          continue;
        }

        const action: Shift = {
          kind: "shift",
          state: neighbour,
        };

        this.actions.set(`${state.id}#${afterDot.name}`, action);
      }
    }
  }

  private buildCanonicalSetsAutomaton(): State[] {
    const canonicalSetsAutomaton: State[] = [
      {
        id: 0,
        items: this.closure([
          { production: this.firstProduction, dotPosition: 0, lookahead: END_MARKER },
        ]),
        goto: new Map(),
      },
    ];

    const stateStack = [...canonicalSetsAutomaton];

    for (const state of stateStack) {
      for (const symbol of this.grammar.symbols) {
        const gotoResult = this.gotoFunc(state.items, symbol);

        const foundState = this.findState(canonicalSetsAutomaton, gotoResult);

        if (foundState) {
          state.goto.set(symbol, foundState.id);
          continue;
        }

        const newState: State = {
          id: canonicalSetsAutomaton.length,
          items: gotoResult,
          goto: new Map(),
        };

        state.goto.set(symbol, canonicalSetsAutomaton.length);

        canonicalSetsAutomaton.push(newState);
        stateStack.push(newState);
      }
    }

    return canonicalSetsAutomaton;
  }

  private findState(canonicalSet: State[], newState: Item[]): State | null {
    for (const existingState of canonicalSet) {
      if (existingState.items.length !== newState.length) {
        continue;
      }

      const areDifferentSets = existingState.items.some((item) => {
        const isIn = newState.some(
          (item2) =>
            item.production === item2.production &&
            item.dotPosition === item2.dotPosition,
        );
        return !isIn;
      });

      if (!areDifferentSets) {
        return existingState;
      }
    }
    return null;
  }

  private gotoFunc(items: Item[], symbol: Symbol): Item[] {
    const gotoSet = new Set<Item>();

    for (const item of items) {
      const symbolAfterDot = item.production.right[item.dotPosition];

      if (symbolAfterDot && symbolAfterDot === symbol) {
        const newItem: Item = {
          production: item.production,
          dotPosition: item.dotPosition + 1,
        };
        gotoSet.add(newItem);
      }
    }

    return this.closure([...gotoSet]);
  }

  private closure(items: Item[]): Item[] {
    const closureSet = items;
    const itemsStack = [...items];

    for (const item of itemsStack) {
      const symbolAfterDot = item.production.right[item.dotPosition];

      if (
        !symbolAfterDot ||
        symbolAfterDot.kind === "terminal" ||
        !symbolAfterDot.produtions
      ) {
        continue;
      }

      for (const production of symbolAfterDot.produtions) {
        const wordAfterDot = item.production.right.slice(item.dotPosition + 1);
        wordAfterDot.push(item.lookahead);

        for (const terminal of this.first(wordAfterDot)) {
          const itemAlreadyInSet = closureSet.find(
            item => item.production === production && item.dotPosition === 0 && item.lookahead === terminal
          );

          if (itemAlreadyInSet) {
            continue;
          }

          const newItem: Item = {
            production,
            dotPosition: 0,
            lookahead: terminal,
          };
          closureSet.push(newItem);
          itemsStack.push(newItem);
        }
      }
    }
    return closureSet;
  }

  follow(nonTerminal: NonTerminal): Set<Terminal> {
    let follow = new Set<Terminal>();

    const followsQueue: NonTerminal[] = [nonTerminal];
    const processedFollows = new Set<NonTerminal>([nonTerminal]);

    for (const followTarget of followsQueue) {
      if (followTarget === this.grammar.startSymbol) {
        follow.add(END_MARKER);
        continue;
      }

      for (const production of this.grammar.productions) {
        production.right.forEach((symbol, index) => {
          if (symbol !== followTarget) {
            return;
          }

          const wordAfterTarget = production.right.slice(index + 1);
          const first = this.first(wordAfterTarget);

          if (!processedFollows.has(production.left) && (first.size === 0 || first.has(EPSILON))) {
            followsQueue.push(production.left);
            processedFollows.add(production.left);
          }

          follow = follow.union(first);
        })
      }
    }

    return follow;
  }

  first(symbols: Symbol[]): Set<Terminal> {
    if (symbols.length === 0) {
      return new Set();
    }

    if (symbols.length === 1) {
      return this.firstToSingle(symbols[0]);
    }

    let first = new Set<Terminal>();

    let symbolIndex = 0;
    let currFirst;

    do {
      currFirst = this.firstToSingle(symbols[symbolIndex]);
      first = new Set<Terminal>([...first, ...currFirst]);
      symbolIndex++;
    } while (currFirst.has(EPSILON));

    return first;
  }

  firstToSingle(symbol: Symbol): Set<Terminal> {
    if (symbol.kind === "terminal") {
      return new Set<Terminal>([symbol]);
    }

    const nonTerminal = symbol as NonTerminal;
    if (!nonTerminal.produtions) {
      return new Set();
    }

    let first = new Set<Terminal>();

    for (const production of nonTerminal.produtions) {
      for (const currSymbol of production.right) {
        if (currSymbol.kind === "terminal") {
          first.add(currSymbol as Terminal);
          break;
        }

        const currFirst = this.firstToSingle(currSymbol);
        first = first.union(currFirst);

        if (currFirst.has(EPSILON)) {
          break;
        }
      }
    }

    return first;
  }
}

export default Parser;
