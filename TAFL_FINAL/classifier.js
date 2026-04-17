/**
 * classifier.js
 * ─────────────────────────────────────────────────────────────
 * Classifies a formal-language expression into one of the four
 * Chomsky hierarchy levels using structural heuristics.
 *
 * APPROACH & LIMITATIONS
 * ──────────────────────
 * Full formal verification of arbitrary expressions would require
 * building a complete automata/grammar theory prover — intractable
 * in plain JS without external libraries.  Instead we apply a
 * layered heuristic pipeline inspired by the distinguishing
 * structural properties of each class:
 *
 *   Regular  → no dependency tracking; describable purely by
 *               finite-state transitions (regex operators only,
 *               no equal-count / mirror / repeat constraints).
 *
 *   CFL      → one "counter" or "stack" dependency (a^n b^n,
 *               balanced parens, single-axis palindrome, one
 *               pair of equal-count groups).
 *
 *   CSL      → multiple simultaneous dependencies (≥2 counters
 *               that must stay equal, e.g. a^n b^n c^n; ww-style
 *               duplication with arbitrary alphabet).
 *
 *   RE       → everything else; includes problems suspected
 *               undecidable for simple heuristics.
 *
 * The classifier works on the TEXTUAL FORM of the expression,
 * not on a runtime automaton — so it can produce false positives
 * for unusual phrasings.  Results are presented with an explicit
 * confidence note.
 */

"use strict";

// ─── Tokeniser ───────────────────────────────────────────────

/**
 * Splits an expression string into a flat token list.
 * Tokens: symbol strings, operators (+, |, *, ., ^), parens.
 */
function tokenise(expr) {
    const tokens = [];
    let i = 0;
    while (i < expr.length) {
        const ch = expr[i];
        if (/[a-z]/.test(ch)) {
            // Collect a run of letters as one "word" token
            let word = ch;
            while (i + 1 < expr.length && /[a-z]/.test(expr[i + 1])) {
                i++; word += expr[i];
            }
            tokens.push({ type: "symbol", value: word });
        } else if ("()|+*.^".includes(ch)) {
            tokens.push({ type: "op", value: ch });
        } else if (/\d/.test(ch)) {
            let num = ch;
            while (i + 1 < expr.length && /\d/.test(expr[i + 1])) {
                i++; num += expr[i];
            }
            tokens.push({ type: "number", value: num });
        }
        // anything else (whitespace) is skipped
        i++;
    }
    return tokens;
}

// ─── Structural Feature Extractor ────────────────────────────

/**
 * Returns a feature bag derived from the token stream.
 */
function extractFeatures(expr, tokens) {
    const features = {
        hasKleeneStar:   false,   // *
        hasUnion:        false,   // | or +
        hasConcatDot:    false,   // explicit .
        hasExponent:     false,   // ^
        hasParens:       false,
        exponentedGroups: [],     // [{symbol, exponent}]  — symbolic exponents like a^n
        numericExponents: [],     // [{symbol, exponent}]  — numeric exponents like a^2
        symbolsBeforeExp: [],     // distinct symbols that carry a ^n exponent
        allSymbols: new Set(),
        rawExpr: expr.toLowerCase().trim(),
    };

    for (let i = 0; i < tokens.length; i++) {
        const t = tokens[i];
        if (t.type === "op") {
            if (t.value === "*") features.hasKleeneStar = true;
            if (t.value === "|" || t.value === "+") features.hasUnion = true;
            if (t.value === ".") features.hasConcatDot = true;
            if (t.value === "(") features.hasParens = true;
            if (t.value === "^") {
                features.hasExponent = true;
                const prev = tokens[i - 1];
                const next = tokens[i + 1];
                if (prev && next) {
                    const sym = prev.value;
                    const exp = next.value;
                    if (next.type === "symbol") {
                        features.exponentedGroups.push({ symbol: sym, exponent: exp });
                        features.symbolsBeforeExp.push(sym);
                    } else if (next.type === "number") {
                        features.numericExponents.push({ symbol: sym, exponent: parseInt(exp, 10) });
                    }
                }
            }
        }
        if (t.type === "symbol") {
            for (const ch of t.value) features.allSymbols.add(ch);
        }
    }

    return features;
}

// ─── Pattern Matchers ────────────────────────────────────────

/** Check for ww-style duplication heuristic in the raw expression */
function looksLikeWordDuplication(raw) {
    // "ww", "wcw", "w w", repeated group like "aba aba", "abab"
    const ww = /\bww\b|\bw\.?w\b/i.test(raw);
    // Detects "aba aba" or exactly repeated tokens
    const dupGroup = /^([a-z]+)\1$/.test(raw.replace(/[\s^n*|+().]/g, ""));
    return ww || dupGroup;
}

/** Count distinct symbolic exponent variables (like n, m, k) */
function countDistinctExpVars(exponentedGroups) {
    return new Set(exponentedGroups.map(g => g.exponent)).size;
}

/** Count how many distinct symbols appear with symbolic exponents */
function countSymbolsWithExponents(exponentedGroups) {
    return new Set(exponentedGroups.map(g => g.symbol)).size;
}

/**
 * Does the expression look like it involves multiple equal-count
 * constraints? (a^n b^n c^n pattern → 3+ symbols each with same exp var)
 */
function hasMultipleEqualCountGroups(features) {
    if (features.exponentedGroups.length < 3) return false;
    const varCounts = {};
    for (const g of features.exponentedGroups) {
        varCounts[g.exponent] = (varCounts[g.exponent] || 0) + 1;
    }
    return Object.values(varCounts).some(v => v >= 3);
}

/** Does it look like a^n b^n (exactly two equal-exponent groups)? */
function hasTwoEqualCountGroups(features) {
    if (features.exponentedGroups.length < 2) return false;
    const varCounts = {};
    for (const g of features.exponentedGroups) {
        varCounts[g.exponent] = (varCounts[g.exponent] || 0) + 1;
    }
    return Object.values(varCounts).some(v => v === 2);
}

/** Does the raw expression contain a palindrome keyword? */
function mentionsPalindrome(raw) {
    return /palindrome|wcw|wc?reverse|w\^r/.test(raw);
}

/** Does the expression only use regex-compatible operators? */
function isPureRegex(features) {
    // Pure regex: Kleene star, union, concat, numeric exponents, no symbolic exponents
    return (
        !features.hasExponent ||
        (features.numericExponents.length > 0 && features.exponentedGroups.length === 0)
    ) && !mentionsPalindrome(features.rawExpr)
      && !looksLikeWordDuplication(features.rawExpr);
}

// ─── Classifier ──────────────────────────────────────────────

/**
 * @param {string} expr  — raw expression string from the keyboard
 * @returns {{ level: string, label: string, explanation: string, confidence: string }}
 */
function classify(expr) {
    if (!expr || expr.trim() === "") {
        return {
            level: "unknown", label: "—",
            explanation: "No expression provided.",
            confidence: "n/a"
        };
    }

    const tokens   = tokenise(expr);
    const features = extractFeatures(expr, tokens);
    const raw      = features.rawExpr;

    // ── STEP 1: Context-Sensitive check (most specific structural test first) ──
    // CSL markers: 3+ symbols with the same exponent variable,
    // or ww-duplication, or explicit "n,m" distinct equal-count pairs

    if (hasMultipleEqualCountGroups(features)) {
        const groups = features.exponentedGroups
            .map(g => `${g.symbol}^${g.exponent}`).join(" ");
        return {
            level: "cs", label: "Context-Sensitive (Type 1)",
            explanation:
                `The expression contains ${features.exponentedGroups.length} groups ` +
                `(${groups}) whose counts must all be equal — a hallmark of ` +
                `Context-Sensitive Languages like aⁿbⁿcⁿ. ` +
                `These require multiple simultaneous counter constraints that exceed ` +
                `what a Pushdown Automaton's single stack can enforce.`,
            confidence: "high"
        };
    }

    if (looksLikeWordDuplication(raw)) {
        return {
            level: "cs", label: "Context-Sensitive (Type 1)",
            explanation:
                `The expression appears to encode a word-duplication pattern (ww). ` +
                `Generating or accepting {ww | w ∈ Σ*} requires the machine to ` +
                `'remember' an arbitrary-length first half while checking it equals ` +
                `the second — beyond a single stack but within a linear-bounded tape.`,
            confidence: "high"
        };
    }

    // ── STEP 2: Context-Free check ──
    // CFL markers: exactly two symbols with same exponent variable (a^n b^n),
    // palindrome structure, one equal-count dependency.

    if (hasTwoEqualCountGroups(features)) {
        const pair = features.exponentedGroups
            .filter((g, _, arr) => arr.filter(x => x.exponent === g.exponent).length === 2)
            .map(g => `${g.symbol}^${g.exponent}`);
        return {
            level: "cf", label: "Context-Free (Type 2)",
            explanation:
                `The expression contains a paired equal-count constraint: ` +
                `${pair.join(" and ")} must be equal. ` +
                `This is the hallmark of Context-Free Languages (e.g. aⁿbⁿ). ` +
                `A Pushdown Automaton can handle exactly one such counter by ` +
                `pushing symbols for the first group and popping for the second.`,
            confidence: "high"
        };
    }

    if (mentionsPalindrome(raw)) {
        return {
            level: "cf", label: "Context-Free (Type 2)",
            explanation:
                `Palindromes (wwᴿ / wcwᴿ) are a classic Context-Free Language. ` +
                `A PDA can recognise them by pushing the first half onto the stack ` +
                `and matching it against the second half. The structure is non-regular ` +
                `because it requires unbounded 'mirror' memory.`,
            confidence: "high"
        };
    }

    // Single symbolic exponent with no equal-count partner → still CFL
    // e.g.  a^n b (not constrained) — actually regular if n is just "repeat"
    // We treat a lone a^n (no partner) as CFL only if there is a second, different symbol group
    if (features.exponentedGroups.length === 1 && features.allSymbols.size >= 2) {
        const g = features.exponentedGroups[0];
        return {
            level: "cf", label: "Context-Free (Type 2)",
            explanation:
                `The expression has a symbolic repetition (${g.symbol}^${g.exponent}) ` +
                `combined with other symbols. Without a matching equal-count partner ` +
                `this looks like a CFL rather than CSL, but the repetition count ` +
                `makes it non-regular. A PDA can push n copies of '${g.symbol}' and ` +
                `then process the rest in a single pass.`,
            confidence: "medium"
        };
    }

    // ── STEP 3: Regular check ──
    // Criteria: pure regex operators (*, |, +, ., numeric exponents, literals),
    // no symbolic exponents, no equal-count or mirror constraints.

    if (isPureRegex(features)) {
        let why = "The expression uses only ";
        const ops = [];
        if (features.hasKleeneStar) ops.push("Kleene star (*)");
        if (features.hasUnion) ops.push("union (| / +)");
        if (features.hasConcatDot || features.allSymbols.size > 0) ops.push("concatenation");
        if (features.numericExponents.length > 0) ops.push("fixed numeric repetition (^n where n is a constant)");
        why += ops.join(", ") || "literal symbols";
        why += ". These operators generate exactly the class of Regular Languages, " +
               "recognisable by a Finite Automaton with no extra memory.";
        return {
            level: "reg", label: "Regular (Type 3)",
            explanation: why,
            confidence: "high"
        };
    }

    // Fallback for lone symbolic exponent on single symbol (e.g. a^n alone)
    if (features.exponentedGroups.length === 1 && features.allSymbols.size === 1) {
        const g = features.exponentedGroups[0];
        return {
            level: "cf", label: "Context-Free (Type 2)",
            explanation:
                `${g.symbol}^${g.exponent} with a symbolic (variable) exponent is ` +
                `not regular — a finite automaton cannot count unboundedly. ` +
                `It fits a CFL pattern where a PDA pushes and pops to verify the count.`,
            confidence: "medium"
        };
    }

    // ── STEP 4: RE fallback ──
    return {
        level: "re", label: "Recursively Enumerable (Type 0)",
        explanation:
            `The expression's structure could not be matched to a Regular, Context-Free, ` +
            `or Context-Sensitive pattern by the heuristic analyser. ` +
            `It may involve complex interdependencies that exceed a linear-bounded tape, ` +
            `or the notation is ambiguous. The safest classification is Recursively ` +
            `Enumerable (Turing-recognisable), the most general class.`,
        confidence: "low — manual review recommended"
    };
}

// ─── Public API ──────────────────────────────────────────────
// Exposed as a global so input-system.js and index.html can call it.
window.ChomskyClassifier = { classify, tokenise, extractFeatures };