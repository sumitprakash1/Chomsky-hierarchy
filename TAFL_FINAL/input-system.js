/**
 * input-system.js
 * ─────────────────────────────────────────────────────────────
 * Builds a controlled on-screen keyboard, manages the input
 * display, enforces validity rules, and renders classification
 * results.  Depends on classifier.js being loaded first.
 *
 * VALIDATION LOGIC
 * ────────────────
 * 1. Consecutive operators  — no two "binary" operators in a row
 *    (e.g. ++ , **, ||, *|).  Kleene star may follow a symbol,
 *    closing paren, or another *.
 * 2. Leading operators      — expression cannot start with a
 *    binary operator (+, |, *, ., ^).
 * 3. Trailing state         — the Analyze button is enabled only
 *    when the expression ends on a "complete" token (symbol,
 *    digit, *, or closing paren).
 * 4. Balanced parentheses   — tracked in real time; closing paren
 *    is disabled when depth === 0.
 * 5. Exponent (^) rules     — may only follow a symbol or closing
 *    paren, and must be followed by a letter (variable) or digit.
 *    A second ^ without an intervening operand is blocked.
 * 6. Each rule is checked on every keystroke; buttons that would
 *    create an invalid next token are visually disabled.
 */

"use strict";

(function () {

    // ─── State ───────────────────────────────────────────────
    let expression = "";          // current expression string
    let parenDepth = 0;           // unclosed ( count

    // ─── DOM refs (set in init) ───────────────────────────────
    let displayEl, resultEl, analyzeBtn;

    // ─── Keyboard layout ─────────────────────────────────────
    const KEYBOARD_ROWS = [
        // Letters — 2 rows of 13
        ["a","b","c","d","e","f","g","h","i","j","k","l","m"],
        ["n","o","p","q","r","s","t","u","v","w","x","y","z"],
        // Operators + Parens + Exponent
        [
            { label: "∪  +",  value: "+",  title: "Union / plus",      cls: "op-btn" },
            { label: "|  OR", value: "|",  title: "Alternation",       cls: "op-btn" },
            { label: "*",     value: "*",  title: "Kleene star",       cls: "op-btn" },
            { label: "·",     value: ".",  title: "Explicit concat",   cls: "op-btn" },
            { label: "^",     value: "^",  title: "Exponent",          cls: "op-btn" },
            { label: "(",     value: "(",  title: "Open paren",        cls: "op-btn" },
            { label: ")",     value: ")",  title: "Close paren",       cls: "op-btn" },
        ],
        // Digit row for exponent values
        ["0","1","2","3","4","5","6","7","8","9"],
        // Control row
        [
            { label: "⌫  Back",   value: "__BACK__",    cls: "ctrl-btn back-btn"    },
            { label: "✕  Clear",  value: "__CLEAR__",   cls: "ctrl-btn clear-btn"   },
            { label: "▶  Analyze",value: "__ANALYZE__", cls: "ctrl-btn analyze-btn", id: "analyzeBtn" },
        ]
    ];

    // ─── Validation helpers ───────────────────────────────────

    const BINARY_OPS = new Set(["+", "|", ".", "^"]);  // need left operand
    const UNARY_POST = new Set(["*"]);                  // only after symbol / ) / *

    /** Last meaningful character of the current expression */
    function lastChar() {
        return expression.length ? expression[expression.length - 1] : "";
    }

    function isSymbolOrDigit(ch) { return /[a-z0-9]/.test(ch); }
    function isCloseParen(ch)    { return ch === ")"; }
    function isOpenParen(ch)     { return ch === "("; }
    function isKleene(ch)        { return ch === "*"; }
    function isBinaryOp(ch)      { return BINARY_OPS.has(ch); }

    /**
     * Returns true if appending `token` would keep the expression valid.
     * token is a single character.
     */
    function canAppend(token) {
        const lc = lastChar();
        const empty = expression === "";

        // ── Letters / digits ──────────────────────────────────
        if (/[a-z]/.test(token)) {
            // Valid after: empty, binary op, open paren, Kleene, another symbol
            if (empty) return true;
            if (isBinaryOp(lc) || isOpenParen(lc) || isSymbolOrDigit(lc) || isKleene(lc)) return true;
            if (isCloseParen(lc)) return true; // implicit concat: (ab)c
            return false;
        }
        if (/[0-9]/.test(token)) {
            // Digits only valid after ^ or after another digit
            return lc === "^" || /[0-9]/.test(lc);
        }

        // ── Kleene Star (*) ───────────────────────────────────
        if (token === "*") {
            if (empty || isBinaryOp(lc) || isOpenParen(lc)) return false;
            return true;  // symbol, ), *, digit all OK
        }

        // ── Binary Operators: + | . ───────────────────────────
        if (token === "+" || token === "|" || token === ".") {
            if (empty) return false;
            if (isBinaryOp(lc) || isOpenParen(lc)) return false;
            return true;
        }

        // ── Exponent (^) ──────────────────────────────────────
        if (token === "^") {
            if (empty) return false;
            // Must follow a letter or closing paren; not another op or ^
            return isSymbolOrDigit(lc) && !/[0-9]/.test(lc) || isCloseParen(lc);
        }

        // ── Open paren ────────────────────────────────────────
        if (token === "(") {
            if (empty) return true;
            if (isBinaryOp(lc) || isOpenParen(lc)) return true;
            if (isSymbolOrDigit(lc) || isCloseParen(lc) || isKleene(lc)) return true; // implicit concat
            return false;
        }

        // ── Close paren ───────────────────────────────────────
        if (token === ")") {
            if (parenDepth <= 0) return false;               // no matching open
            if (empty || isBinaryOp(lc) || isOpenParen(lc)) return false;
            return true;
        }

        return false;
    }

    /** Is the expression in a "complete" state (can be analysed)? */
    function isComplete() {
        if (!expression) return false;
        if (parenDepth !== 0) return false;
        const lc = lastChar();
        // Must end on symbol, digit, *, or )
        return isSymbolOrDigit(lc) || isKleene(lc) || isCloseParen(lc);
    }

    // ─── Input mutation ───────────────────────────────────────

    function appendToken(token) {
        if (!canAppend(token)) return;
        if (token === "(") parenDepth++;
        if (token === ")") parenDepth--;
        expression += token;
        refresh();
    }

    function backspace() {
        if (!expression) return;
        const removed = expression[expression.length - 1];
        if (removed === "(") parenDepth--;
        if (removed === ")") parenDepth++;
        expression = expression.slice(0, -1);
        refresh();
    }

    function clear() {
        expression = "";
        parenDepth = 0;
        resultEl.innerHTML = "";
        resultEl.className = "chomsky-result";
        // Hide classifier zoom if present
        var wrap = document.getElementById("classifierZoomWrap");
        if (wrap) wrap.style.display = "none";
        refresh();
    }

    // ─── UI refresh ───────────────────────────────────────────

    function refresh() {
        // Update display
        displayEl.textContent = expression || "";
        displayEl.classList.toggle("has-content", expression.length > 0);

        // Update cursor placeholder
        displayEl.setAttribute("data-placeholder",
            expression ? "" : "Use the keyboard below to build an expression…");

        // Enable / disable every key button
        const kbd = document.getElementById("chomsky-keyboard");
        if (!kbd) return;
        kbd.querySelectorAll("[data-token]").forEach(btn => {
            const tok = btn.dataset.token;
            if (tok === "__BACK__") {
                btn.disabled = !expression;
            } else if (tok === "__CLEAR__") {
                btn.disabled = !expression;
            } else if (tok === "__ANALYZE__") {
                btn.disabled = !isComplete();
            } else {
                btn.disabled = !canAppend(tok);
            }
        });
    }

    // ─── Render result ────────────────────────────────────────

    const LEVEL_META = {
        reg: { color: "#0d47a1", bg: "#e3f2fd", border: "#90caf9", icon: "◉", tag: "REG" },
        cf:  { color: "#33691e", bg: "#f1f8e9", border: "#aed581", icon: "◎", tag: "CFL" },
        cs:  { color: "#e65100", bg: "#fff3e0", border: "#ffcc02", icon: "○", tag: "CSL" },
        re:  { color: "#b71c1c", bg: "#ffebee", border: "#ef9a9a", icon: "◌", tag: "RE"  },
        unknown: { color: "#555", bg: "#f5f5f5", border: "#ccc",   icon: "?", tag: "?"   },
    };

    function renderResult(result) {
        const m = LEVEL_META[result.level] || LEVEL_META.unknown;

        resultEl.innerHTML = `
            <div class="result-badge" style="background:${m.bg}; border-color:${m.border};">
                <span class="result-icon" style="color:${m.color}">${m.icon}</span>
                <div class="result-text">
                    <div class="result-label" style="color:${m.color}">${result.label}</div>
                    <div class="result-explanation">${result.explanation}</div>
                    <div class="result-confidence">
                        <span class="conf-label">Classifier confidence:</span>
                        <span class="conf-value">${result.confidence}</span>
                    </div>
                </div>
            </div>
        `;
        resultEl.className = "chomsky-result result-visible";

        // Scroll result into view smoothly
        resultEl.scrollIntoView({ behavior: "smooth", block: "nearest" });

        // ── NEW: trigger hierarchy zoom animation ──
        if (typeof window.onClassifierResult === "function") {
            window.onClassifierResult(result.level);
        }
    }

    // ─── Keyboard builder ─────────────────────────────────────

    function buildKeyboard(container) {
        const kbd = document.createElement("div");
        kbd.id = "chomsky-keyboard";
        kbd.className = "chomsky-keyboard";

        KEYBOARD_ROWS.forEach((row, ri) => {
            const rowEl = document.createElement("div");
            rowEl.className = "kbd-row kbd-row-" + ri;

            row.forEach(key => {
                const btn = document.createElement("button");
                btn.type = "button";

                if (typeof key === "string") {
                    // Plain symbol/digit
                    btn.className = /[a-z]/.test(key) ? "sym-btn" : "digit-btn";
                    btn.textContent = key;
                    btn.dataset.token = key;
                    btn.title = key;
                } else {
                    btn.className = key.cls || "sym-btn";
                    btn.textContent = key.label;
                    btn.dataset.token = key.value;
                    if (key.title) btn.title = key.title;
                    if (key.id) btn.id = key.id;
                }

                btn.addEventListener("click", () => {
                    const tok = btn.dataset.token;
                    if (tok === "__BACK__")    backspace();
                    else if (tok === "__CLEAR__")   clear();
                    else if (tok === "__ANALYZE__") {
                        if (!isComplete()) return;
                        const res = window.ChomskyClassifier.classify(expression);
                        renderResult(res);
                    } else {
                        appendToken(tok);
                    }
                });

                rowEl.appendChild(btn);
            });

            kbd.appendChild(rowEl);
        });

        container.appendChild(kbd);
    }

    // ─── Init ─────────────────────────────────────────────────

    function init() {
        const section = document.getElementById("chomsky-input-section");
        if (!section) return; // section not present in page

        // Display field
        displayEl = document.createElement("div");
        displayEl.id = "chomsky-display";
        displayEl.className = "chomsky-display";
        displayEl.setAttribute("data-placeholder", "Use the keyboard below to build an expression…");
        displayEl.setAttribute("aria-label", "Expression input");
        displayEl.setAttribute("role", "textbox");
        displayEl.setAttribute("aria-readonly", "true");
        section.appendChild(displayEl);

        // Result area
        resultEl = document.createElement("div");
        resultEl.className = "chomsky-result";
        resultEl.setAttribute("aria-live", "polite");
        section.appendChild(resultEl);

        // Build keyboard
        buildKeyboard(section);

        // Initial state
        refresh();
    }

    // Run after DOM ready
    if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", init);
    } else {
        init();
    }

})();