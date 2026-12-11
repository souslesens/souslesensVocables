/**
 * Minimal Markdown renderer for the answers of a chat, written in the classes of the chatBotInterface.
 *
 * Escape-first by construction: the text is HTML-escaped before any transformation, so `<` is
 * already `&lt;` and no markup coming from the model, or from an ontology label the model quoted,
 * can reach the DOM. Every tag below is one this file wrote itself. That is why this exists instead
 * of a Markdown library: rendering a library's HTML would need a sanitizer, and there is none in
 * this page.
 *
 * Supported on purpose, because that is what the answers actually contain: headings, bold, inline
 * code, fenced code, bullet and numbered lists, links, paragraphs. Single-asterisk italics are left
 * alone: they collide with bullet markers and the answers do not use them.
 */

var RenderMarkdown = (function () {
    var self = {};

    // used by the answer footer and by every code block
    self.copyIconSvg = '<svg class="chatBotInterface-icon" viewBox="0 0 24 24" aria-hidden="true"><rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V5a2 2 0 0 1 2-2h8"/></svg>';

    self.headingRegex = /^(#{1,4})\s+(.*)$/;
    self.bulletItemRegex = /^\s*[-*+]\s+(.*)$/;
    self.numberedItemRegex = /^\s*\d+[.)]\s+(.*)$/;
    self.fenceRegex = /^\s*```/;
    self.boldRegex = /\*\*([^*]+)\*\*/g;
    self.inlineCodeRegex = /`([^`]+)`/g;
    self.linkRegex = /\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g;

    // a link writes its URL inside a double quoted href, where a quote in the URL would close the attribute
    self.doubleQuoteRegex = /"/g;

    self.escapeHtml = function (rawText) {
        var escapedText = $("<div>")
            .text(rawText === undefined || rawText === null ? "" : rawText)
            .html();
        var attributeSafeText = escapedText.replace(self.doubleQuoteRegex, "&quot;");
        return attributeSafeText;
    };

    /**
     * A fenced block, with the button that copies it. Code and SPARQL queries are what a user takes
     * out of the chat to run elsewhere, so the copy sits on the block itself rather than only on
     * the whole answer. The button carries no payload: ChatBotInterface reads the text back off the
     * `<pre>` at click time, which is by construction the exact code shown.
     */
    self.codeBlockHtml = function (escapedCodeLines) {
        var codeBlockHtml =
            '<div class="chatBotInterface-code-block">' +
            '<button class="chatBotInterface-icon-button chatBotInterface-copy-code-button" title="Copy this block">' +
            self.copyIconSvg +
            "</button>" +
            "<pre><code>" +
            escapedCodeLines.join("\n") +
            "</code></pre>" +
            "</div>";
        return codeBlockHtml;
    };

    /** Inline marks, applied to text that is already escaped. Code first, so it wins over bold. */
    self.renderInline = function (escapedText) {
        var withCode = escapedText.replace(self.inlineCodeRegex, "<code>$1</code>");
        var withLinks = withCode.replace(self.linkRegex, '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>');
        var withBold = withLinks.replace(self.boldRegex, "<strong>$1</strong>");
        return withBold;
    };

    /**
     * Block structure, line by line. A small state machine rather than a grammar: lists and fenced
     * code are the only constructs that span several lines.
     */
    self.render = function (rawText) {
        var lines = self.escapeHtml(rawText).split("\n");

        var htmlParts = [];
        var paragraphLines = [];
        var openListTag = null;
        var codeLines = null;

        function closeParagraph() {
            if (paragraphLines.length === 0) {
                return;
            }
            htmlParts.push("<p>" + self.renderInline(paragraphLines.join("<br>")) + "</p>");
            paragraphLines = [];
        }

        function closeList() {
            if (!openListTag) {
                return;
            }
            htmlParts.push("</" + openListTag + ">");
            openListTag = null;
        }

        function openList(listTag) {
            if (openListTag === listTag) {
                return;
            }
            closeList();
            htmlParts.push("<" + listTag + ">");
            openListTag = listTag;
        }

        for (var lineIndex = 0; lineIndex < lines.length; lineIndex++) {
            var line = lines[lineIndex];

            if (self.fenceRegex.test(line)) {
                if (codeLines === null) {
                    closeParagraph();
                    closeList();
                    codeLines = [];
                } else {
                    htmlParts.push(self.codeBlockHtml(codeLines));
                    codeLines = null;
                }
                continue;
            }
            if (codeLines !== null) {
                codeLines.push(line);
                continue;
            }

            if (line.trim() === "") {
                closeParagraph();
                closeList();
                continue;
            }

            var headingMatch = line.match(self.headingRegex);
            if (headingMatch) {
                closeParagraph();
                closeList();
                var headingLevel = Math.min(headingMatch[1].length + 2, 6);
                htmlParts.push("<h" + headingLevel + ">" + self.renderInline(headingMatch[2]) + "</h" + headingLevel + ">");
                continue;
            }

            var bulletMatch = line.match(self.bulletItemRegex);
            if (bulletMatch) {
                closeParagraph();
                openList("ul");
                htmlParts.push("<li>" + self.renderInline(bulletMatch[1]) + "</li>");
                continue;
            }

            var numberedMatch = line.match(self.numberedItemRegex);
            if (numberedMatch) {
                closeParagraph();
                openList("ol");
                htmlParts.push("<li>" + self.renderInline(numberedMatch[1]) + "</li>");
                continue;
            }

            closeList();
            paragraphLines.push(line);
        }

        if (codeLines !== null) {
            htmlParts.push(self.codeBlockHtml(codeLines));
        }
        closeParagraph();
        closeList();

        var renderedHtml = htmlParts.join("");
        return renderedHtml;
    };

    return self;
})();

export default RenderMarkdown;
window.RenderMarkdown = RenderMarkdown;
