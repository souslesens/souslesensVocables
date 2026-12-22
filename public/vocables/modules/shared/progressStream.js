/**
 * POST to a route answering one JSON event per line while it runs, the events read as they come.
 * @module ProgressStream
 */
var ProgressStream = (function () {
    var self = {};

    // fetch rather than $.ajax: the answer is read line by line while the route goes on; an error met before the route
    // started answers plain JSON. onStreamEnd(errorText, errorBody): errorText null once the stream is read, errorBody the
    // parsed JSON of a route that could not start, null otherwise. abortSignal, optional, cuts the request
    self.post = function (route, requestBody, onProgressEvent, onStreamEnd, abortSignal) {
        fetch(Config.apiUrl + route, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(requestBody),
            signal: abortSignal,
        })
            .then(function (response) {
                if (!response.ok) {
                    return response.text().then(function (errorText) {
                        var errorMessage = errorText;
                        var errorBody = null;
                        // the route answers { error }, the request validation { errors: [...] }
                        try {
                            errorBody = JSON.parse(errorText);
                            errorMessage = errorBody.error || JSON.stringify(errorBody.errors);
                        } catch (_parseError) {
                            errorMessage = errorText;
                        }
                        onStreamEnd("could not start: " + errorMessage, errorBody);
                    });
                }
                return self.readProgressEvents(response.body.getReader(), new TextDecoder(), "", onProgressEvent, onStreamEnd);
            })
            .catch(function (error) {
                onStreamEnd(error.message, null);
            });
    };

    self.readProgressEvents = function (reader, decoder, pendingText, onProgressEvent, onStreamEnd) {
        return reader.read().then(function (chunk) {
            if (chunk.done) {
                return onStreamEnd(null, null);
            }
            var receivedText = pendingText + decoder.decode(chunk.value, { stream: true });
            var lines = receivedText.split("\n");
            // the last line may be cut in the middle, it waits for the next chunk
            var unfinishedLine = lines.pop();
            lines.forEach(function (line) {
                if (line) {
                    onProgressEvent(JSON.parse(line));
                }
            });
            return self.readProgressEvents(reader, decoder, unfinishedLine, onProgressEvent, onStreamEnd);
        });
    };

    return self;
})();

export default ProgressStream;
window.ProgressStream = ProgressStream;
