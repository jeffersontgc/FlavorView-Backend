import {
  ASTVisitor,
  FragmentDefinitionNode,
  GraphQLError,
  Kind,
  SelectionSetNode,
  ValidationContext,
  ValidationRule,
} from 'graphql';
import { GRAPHQL_LIMITS } from '../../utils/constants.js';

/**
 * Deepest field nesting under a selection set, fragments expanded. Cyclic
 * spreads are skipped here: the standard NoFragmentCycles rule reports them.
 */
export const measureSelectionDepth = (
  selectionSet: SelectionSetNode,
  fragments: ReadonlyMap<string, FragmentDefinitionNode>,
  visitedFragments: ReadonlySet<string> = new Set(),
): number => {
  let deepest = 0;
  for (const selection of selectionSet.selections) {
    if (selection.kind === Kind.FIELD) {
      const childDepth = selection.selectionSet
        ? measureSelectionDepth(selection.selectionSet, fragments, visitedFragments)
        : 0;
      deepest = Math.max(deepest, 1 + childDepth);
    } else if (selection.kind === Kind.INLINE_FRAGMENT) {
      deepest = Math.max(
        deepest,
        measureSelectionDepth(selection.selectionSet, fragments, visitedFragments),
      );
    } else {
      const fragmentName = selection.name.value;
      const fragment = fragments.get(fragmentName);
      if (!fragment || visitedFragments.has(fragmentName)) continue;
      deepest = Math.max(
        deepest,
        measureSelectionDepth(
          fragment.selectionSet,
          fragments,
          new Set([...visitedFragments, fragmentName]),
        ),
      );
    }
  }
  return deepest;
};

// Rejects operations nested deeper than `maxDepth` before any resolver runs.
export const createDepthLimitRule =
  (maxDepth: number = GRAPHQL_LIMITS.MAX_DEPTH): ValidationRule =>
  (context: ValidationContext): ASTVisitor => {
    const fragments = new Map<string, FragmentDefinitionNode>();
    for (const definition of context.getDocument().definitions) {
      if (definition.kind === Kind.FRAGMENT_DEFINITION) {
        fragments.set(definition.name.value, definition);
      }
    }
    return {
      OperationDefinition(operation) {
        const depth = measureSelectionDepth(operation.selectionSet, fragments);
        if (depth <= maxDepth) return;
        context.reportError(
          new GraphQLError(
            `Operation depth ${depth} exceeds the maximum of ${maxDepth}.`,
            {
              nodes: [operation],
              extensions: { code: GRAPHQL_LIMITS.COST_ERROR_CODE },
            },
          ),
        );
      },
    };
  };
