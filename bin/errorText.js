/**
 * The SPARQL layer reports a failure in three shapes: an `Error`, the raw triplestore body as a
 * string (`httpProxy` forwards it as-is when Virtuoso answers with an error instead of bindings),
 * and the server-side ajax shim's `{ responseText }`. Only the first carries `message`, so reading
 * `message` alone turned every triplestore syntax error into `[object Object]` and dropped the one
 * sentence that says what to correct, which is the sentence an agent needs to fix its own query.
 * @param {Error|string|object} executionError
 * @returns {string} Text safe to hand back to the caller.
 */
function describeExecutionError(executionError) {
    if (typeof executionError === "string") {
        return executionError;
    }
    if (executionError && typeof executionError.responseText === "string" && executionError.responseText.length > 0) {
        return executionError.responseText;
    }
    if (executionError && typeof executionError.message === "string" && executionError.message.length > 0) {
        return executionError.message;
    }
    // Node gives an AggregateError, its message empty, when no address of a host answers
    if (executionError && Array.isArray(executionError.errors) && executionError.errors.length > 0) {
        const attemptTexts = executionError.errors.map(describeExecutionError);
        return attemptTexts.join("; ");
    }
    try {
        return JSON.stringify(executionError);
    } catch (_circularStructureError) {
        return String(executionError);
    }
}

export { describeExecutionError };
