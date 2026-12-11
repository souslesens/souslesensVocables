// The chat UI shared by MappingModelerPlus, the sls-virtual-db-creator plugin and the sls-chatbot plugin
// (public/vocables/modules/shared/chatBotInterface.js): each chat opens styled, sends through its own route,
// stops, resets, lists its history, folds, and only one chat panel is on screen after a tool switch.
// Runs against a local server: SLS_URL (default http://localhost:3100), the MCP server of the chat bot at
// SLS_MCP_URL (default http://localhost:3111/mcp), the chat bot reaching for <host>:3011/mcp otherwise.

/* global window, document, navigator, Config, MainController, VirtualDbCreator_discussion, MappingModelerPlusChat */
import { test, expect } from "@playwright/test";
import * as path from "path";

const baseUrl = process.env.SLS_URL || "http://localhost:3100";
const mcpUrl = process.env.SLS_MCP_URL || "http://localhost:3111/mcp";
const screenshotDir = process.env.CHAT_SCREENSHOT_DIR || path.resolve("test-results", "chat-e2e");
// one database, its guesses saved in the mapping: the chat shows under the master data graph
const mappedSource = "ADVENTUREWORKS_AI_TEST";
const toolLoadTimeoutMs = 150000;
// an answer of the LLM behind the chat routes takes tens of seconds
const answerTimeoutMs = 240000;
const staticFileRegex = /\.(js|html|css)(\?|$)/;
const defaultMcpUrlRegex = /^http:\/\/localhost:3011\/mcp/;
const elapsedSecondsRegex = /^(\d+) s$/;
// the files of the three chats; index.html also asks for files of other tools, reported apart
const chatFileRegex = /chatBotInterface|renderMarkdown|mappingModelerPlus|\/plugins\/sls-(chatbot|virtual-db-creator)\//i;

test.use({ baseURL: baseUrl, permissions: ["clipboard-read", "clipboard-write"] });
test.describe.configure({ timeout: 600000 });

function watchPage(page) {
    const pageProblems = { consoleErrors: [], pageErrors: [], failedFiles: [], chatRequests: [] };
    page.on("console", (message) => {
        if (message.type() == "error") {
            pageProblems.consoleErrors.push(message.text());
        }
    });
    page.on("pageerror", (error) => pageProblems.pageErrors.push(error.message));
    page.on("response", (response) => {
        if (response.status() < 400) {
            return;
        }
        if (staticFileRegex.test(response.url())) {
            pageProblems.failedFiles.push(response.status() + " " + response.url());
        } else {
            console.log("other response >= 400:", response.status(), response.url());
        }
    });
    page.on("request", (request) => {
        if (request.method() == "POST") {
            pageProblems.chatRequests.push(request.url());
        }
    });
    page.on("dialog", (dialog) => dialog.accept());
    return pageProblems;
}

async function routeMcpToTestServer(page) {
    await page.route(defaultMcpUrlRegex, (route) => route.continue({ url: mcpUrl }));
}

async function screenshot(page, name) {
    const screenshotPath = path.join(screenshotDir, name + ".png");
    await page.screenshot({ path: screenshotPath });
    return screenshotPath;
}

function expectNoLoadProblem(pageProblems) {
    expect(pageProblems.pageErrors, "page errors").toEqual([]);
    const failedChatFiles = pageProblems.failedFiles.filter((failedFile) => chatFileRegex.test(failedFile));
    expect(failedChatFiles, "chat js/html/css answered >= 400").toEqual([]);
    console.log("other files answered >= 400:", JSON.stringify(pageProblems.failedFiles));
}

async function checkStyled(page) {
    await expect(page.locator("#chatBotInterface-panel")).toBeVisible();
    const sendButtonStyle = await page.evaluate(() => {
        var computedStyle = getComputedStyle(document.getElementById("chatBotInterface-sendButton"));
        return { borderRadius: computedStyle.borderRadius, backgroundColor: computedStyle.backgroundColor, width: computedStyle.width };
    });
    // a button the stylesheet missed: square, grey ButtonFace
    expect(sendButtonStyle.borderRadius).not.toBe("0px");
    expect(["rgb(239, 239, 239)", "rgb(240, 240, 240)", "rgba(0, 0, 0, 0)"]).not.toContain(sendButtonStyle.backgroundColor);
    return sendButtonStyle;
}

async function checkInputGrows(page) {
    const input = page.locator("#chatBotInterface-input");
    const singleLineHeight = await input.evaluate((inputElement) => inputElement.getBoundingClientRect().height);
    await input.fill("line 1\nline 2\nline 3\nline 4");
    const multiLineHeight = await input.evaluate((inputElement) => inputElement.getBoundingClientRect().height);
    expect(multiLineHeight).toBeGreaterThan(singleLineHeight);
    await input.fill("");
    return { singleLineHeight, multiLineHeight };
}

// the user turn, the working row counting seconds, then an answer or an error turn
async function askQuestion(page, questionText, chatRoute, pageProblems, isStopButton) {
    const userTurnCount = await page.locator(".chatBotInterface-turn-user").count();
    const requestCount = pageProblems.chatRequests.length;
    await page.locator("#chatBotInterface-input").fill(questionText);
    await page.locator("#chatBotInterface-sendButton").click();
    await expect(page.locator(".chatBotInterface-turn-user")).toHaveCount(userTurnCount + 1);
    await expect(page.locator(".chatBotInterface-turn-user").last()).toHaveText(questionText);
    if (isStopButton) {
        await expect(page.locator("#chatBotInterface-sendButton")).toHaveAttribute("title", "Stop the answer");
    } else {
        await expect(page.locator("#chatBotInterface-sendButton")).toBeDisabled();
    }
    const sentRequests = pageProblems.chatRequests.slice(requestCount);
    expect(sentRequests.some((requestUrl) => requestUrl.includes(chatRoute))).toBe(true);
    return sentRequests;
}

// a short question may be answered before the first tick: the row is then checked counting 0 s
async function readElapsedSeconds(page) {
    const elapsedLocator = page.locator("#chatBotInterface-working .chatBotInterface-working-elapsed");
    const firstElapsedText = await elapsedLocator.textContent({ timeout: 5000 });
    expect(firstElapsedText).toMatch(elapsedSecondsRegex);
    await page.waitForTimeout(1200);
    const isStillWorking = (await elapsedLocator.count()) > 0;
    const elapsedText = isStillWorking ? await elapsedLocator.textContent() : firstElapsedText + ", answered before the first tick";
    return elapsedText;
}

async function waitForOutcome(page, assistantTurnCount, errorTurnCount) {
    await page.waitForFunction(
        ([assistantCount, errorCount]) =>
            document.getElementById("chatBotInterface-working") == null &&
            (document.querySelectorAll(".chatBotInterface-copy-button").length > assistantCount || document.querySelectorAll(".chatBotInterface-turn-error").length > errorCount),
        [assistantTurnCount, errorTurnCount],
        { timeout: answerTimeoutMs },
    );
    const outcome = await page.evaluate(() => {
        var errorTurns = document.querySelectorAll(".chatBotInterface-turn-error");
        var copyButtons = document.querySelectorAll(".chatBotInterface-copy-button");
        var assistantTurns = document.querySelectorAll(".chatBotInterface-turn-assistant");
        var lastAssistantTurn = assistantTurns[assistantTurns.length - 1];
        return {
            errorText: errorTurns.length ? errorTurns[errorTurns.length - 1].textContent : null,
            copyButtonCount: copyButtons.length,
            answerHtml: lastAssistantTurn ? lastAssistantTurn.innerHTML.substring(0, 400) : null,
            sendButtonTitle: document.getElementById("chatBotInterface-sendButton").getAttribute("title"),
        };
    });
    return outcome;
}

async function countTurns(page) {
    const turnCounts = await page.evaluate(() => ({
        assistantCount: document.querySelectorAll(".chatBotInterface-copy-button").length,
        errorCount: document.querySelectorAll(".chatBotInterface-turn-error").length,
    }));
    return turnCounts;
}

async function checkCopyButton(page) {
    const copyButton = page.locator(".chatBotInterface-copy-button").last();
    await expect(copyButton).toBeVisible();
    const answerText = await copyButton.getAttribute("data-answer-text");
    await copyButton.click();
    const clipboardText = await page.evaluate(() => navigator.clipboard.readText());
    expect(clipboardText).toBe(answerText);
}

async function checkStop(page, questionText, stoppedSelector) {
    await page.locator("#chatBotInterface-input").fill(questionText);
    await page.locator("#chatBotInterface-sendButton").click();
    await expect(page.locator("#chatBotInterface-sendButton")).toHaveAttribute("title", "Stop the answer");
    const elapsedLocator = page.locator("#chatBotInterface-working .chatBotInterface-working-elapsed");
    await expect(elapsedLocator).toHaveText(elapsedSecondsRegex);
    await expect(elapsedLocator).not.toHaveText("0 s", { timeout: 5000 });
    const elapsedText = await elapsedLocator.textContent();
    await page.locator("#chatBotInterface-sendButton").click();
    await expect(page.locator(stoppedSelector).last()).toHaveText("Stopped");
    await expect(page.locator("#chatBotInterface-sendButton")).toHaveAttribute("title", "Send");
    await expect(page.locator("#chatBotInterface-working")).toHaveCount(0);
    return elapsedText;
}

async function checkReset(page) {
    await page.locator("#chatBotInterface-resetButton").click();
    await expect(page.locator("#chatBotInterface-thread > *")).toHaveCount(0);
}

async function checkHistory(page) {
    await page.locator("#chatBotInterface-historyButton").click();
    const historyMenu = page.locator("#chatBotInterface-historyMenu");
    await expect(historyMenu).toBeVisible();
    const itemCount = await page.locator(".chatBotInterface-history-item").count();
    const historyLength = await page.evaluate(() => Config.chatHistoryLength);
    expect(itemCount).toBeLessThanOrEqual(historyLength);
    // outside the panel and its menu
    await page.mouse.click(5, 300);
    await expect(historyMenu).toBeHidden();
    return { itemCount, historyLength };
}

async function checkFold(page) {
    const panel = page.locator("#chatBotInterface-panel");
    const foldButton = page.locator("#chatBotInterface-foldButton");
    await expect(foldButton).toBeVisible();
    await foldButton.click();
    await expect(panel).toHaveClass(/chatBotInterface-collapsed/);
    await expect(page.locator("#chatBotInterface-transcript")).toBeHidden();
    await expect(foldButton).toHaveAttribute("title", "Unfold the conversation");
    await foldButton.click();
    await expect(panel).not.toHaveClass(/chatBotInterface-collapsed/);
    await expect(page.locator("#chatBotInterface-transcript")).toBeVisible();
}

async function openMappingModelerPlus(page) {
    await page.goto("/vocables/?tool=MappingModelerPlus&source=" + mappedSource);
    await expect(page.locator("#chatBotInterface-belowGraph")).toBeVisible({ timeout: toolLoadTimeoutMs });
}

// no ontology was ever generated on this server: the chat shows for the run name the plugin gives the source
async function openVirtualDbCreator(page) {
    await page.goto("/vocables/?tool=sls-virtual-db-creator&source=" + mappedSource);
    await page.waitForFunction(() => window.VirtualDbCreator_discussion && document.getElementById("chatBotInterface-panel") && document.getElementById("virtualDbCreator_runsDiv"), null, {
        timeout: toolLoadTimeoutMs,
    });
    await page.evaluate((source) => VirtualDbCreator_discussion.showForRun(source + "_ontology"), mappedSource);
    await expect(page.locator("#chatBotInterface-belowGraph")).toBeVisible();
}

async function openChatbot(page) {
    await page.goto("/vocables/?tool=sls-chatbot");
    await expect(page.locator("#chatbot-statusDiv")).toContainText("MCP tools", { timeout: toolLoadTimeoutMs });
}

test("MappingModelerPlus chat", async ({ page }) => {
    const pageProblems = watchPage(page);
    await openMappingModelerPlus(page);
    await page.waitForTimeout(1000);
    expectNoLoadProblem(pageProblems);
    await checkStyled(page);
    await checkInputGrows(page);
    await screenshot(page, "mmp-1-opened");

    const turnCounts = await countTurns(page);
    await askQuestion(page, "In one short sentence, what is this database about?", "/api/v1/ai/mappingModelerPlus/chat", pageProblems, true);
    console.log("MMP elapsed:", await readElapsedSeconds(page));
    await screenshot(page, "mmp-2-working");
    const outcome = await waitForOutcome(page, turnCounts.assistantCount, turnCounts.errorCount);
    console.log("MMP outcome:", JSON.stringify(outcome));
    await screenshot(page, "mmp-3-answer");
    expect(outcome.sendButtonTitle).toBe("Send");
    if (!outcome.errorText) {
        await checkCopyButton(page);
    }

    console.log(
        "MMP elapsed before stop:",
        await checkStop(page, "Read the database: for each of its tables, count its rows with a query, then list them all with their columns.", ".chatBotInterface-turn-error"),
    );
    await screenshot(page, "mmp-4-stopped");
    await checkFold(page);
    await checkReset(page);
    console.log("MMP history:", JSON.stringify(await checkHistory(page)));
    await screenshot(page, "mmp-5-reset");
    console.log("MMP console errors:", JSON.stringify(pageProblems.consoleErrors));
    expect(pageProblems.pageErrors).toEqual([]);
});

// the tool calls of an answer go back to the model: a follow-up question about a query is answered without running it again
test("MappingModelerPlus chat keeps the tool results for the next question", async ({ page }) => {
    const pageProblems = watchPage(page);
    const chatRequestBodies = [];
    page.on("request", (request) => {
        if (request.url().includes("/api/v1/ai/mappingModelerPlus/chat")) {
            chatRequestBodies.push(request.postDataJSON());
        }
    });
    await openMappingModelerPlus(page);

    let turnCounts = await countTurns(page);
    await askQuestion(page, "Run one SQL query counting the rows of one table of your choice, then give only the table name and the count.", "/api/v1/ai/mappingModelerPlus/chat", pageProblems, true);
    let outcome = await waitForOutcome(page, turnCounts.assistantCount, turnCounts.errorCount);
    expect(outcome.errorText).toBeNull();
    const keptToolResultCount = await page.evaluate(() => {
        var toolResultBlocks = [];
        MappingModelerPlusChat.messages.forEach(function (message) {
            if (Array.isArray(message.content)) {
                message.content.forEach(function (block) {
                    if (block.type == "tool_result") {
                        toolResultBlocks.push(block);
                    }
                });
            }
        });
        return toolResultBlocks.length;
    });
    expect(keptToolResultCount).toBeGreaterThan(0);
    const queryTableCount = await page.locator("#chatBotInterface-thread .masterData-evidenceTable").count();
    await screenshot(page, "mmp-memory-1-first-answer");

    turnCounts = await countTurns(page);
    await askQuestion(page, "Without running any new query: what exact SQL did you run, and what did it return?", "/api/v1/ai/mappingModelerPlus/chat", pageProblems, true);
    outcome = await waitForOutcome(page, turnCounts.assistantCount, turnCounts.errorCount);
    await screenshot(page, "mmp-memory-2-follow-up");
    expect(outcome.errorText).toBeNull();
    const followUpBody = chatRequestBodies[chatRequestBodies.length - 1];
    const sentToolTurns = followUpBody.messages.filter((message) => Array.isArray(message.content));
    expect(sentToolTurns.length).toBeGreaterThan(0);
    // no query ran again: the tables of the thread are the ones of the first answer
    await expect(page.locator("#chatBotInterface-thread .masterData-evidenceTable")).toHaveCount(queryTableCount);
    console.log("MMP follow-up answer:", outcome.answerHtml);
    expect(pageProblems.pageErrors).toEqual([]);
});

test("sls-virtual-db-creator chat", async ({ page }) => {
    const pageProblems = watchPage(page);
    await openVirtualDbCreator(page);
    await page.waitForTimeout(1000);
    expectNoLoadProblem(pageProblems);
    await checkStyled(page);
    await checkInputGrows(page);
    await screenshot(page, "vdb-1-opened");

    const turnCounts = await countTurns(page);
    // the plugin has no stop: its send button is disabled while the agent answers
    await askQuestion(page, "In one short sentence, what does this ontology model?", "/api/v1/ai/ontologyFromDb/revise", pageProblems, false);
    const outcome = await waitForOutcome(page, turnCounts.assistantCount, turnCounts.errorCount);
    console.log("VDB outcome:", JSON.stringify(outcome));
    await screenshot(page, "vdb-2-answer");
    await expect(page.locator("#chatBotInterface-sendButton")).toBeEnabled();
    if (!outcome.errorText) {
        await checkCopyButton(page);
    }
    await checkFold(page);
    await checkReset(page);
    console.log("VDB history:", JSON.stringify(await checkHistory(page)));
    console.log("VDB console errors:", JSON.stringify(pageProblems.consoleErrors));
    expect(pageProblems.pageErrors).toEqual([]);
});

test("sls-chatbot chat, full and reduced in Lineage", async ({ page }) => {
    const pageProblems = watchPage(page);
    await routeMcpToTestServer(page);
    await openChatbot(page);
    expectNoLoadProblem(pageProblems);
    await checkStyled(page);
    await checkInputGrows(page);
    await checkReset(page);
    await screenshot(page, "chatbot-1-opened");

    const turnCounts = await countTurns(page);
    await askQuestion(page, "Answer with the single word hello, in bold, without calling any tool.", "/api/v1/ai/complete", pageProblems, true);
    console.log("Chatbot elapsed:", await readElapsedSeconds(page));
    const outcome = await waitForOutcome(page, turnCounts.assistantCount, turnCounts.errorCount);
    console.log("Chatbot outcome:", JSON.stringify(outcome));
    await screenshot(page, "chatbot-2-answer");
    expect(outcome.sendButtonTitle).toBe("Send");
    if (!outcome.errorText) {
        await checkCopyButton(page);
    }

    console.log("Chatbot elapsed before stop:", await checkStop(page, "Search the labels pump, valve and compressor, then describe the classes found in each source.", ".chatBotInterface-time"));
    await screenshot(page, "chatbot-3-stopped");
    console.log("Chatbot history:", JSON.stringify(await checkHistory(page)));
    // only the reduced panel shows the fold button
    await expect(page.locator("#chatBotInterface-foldButton")).toBeHidden();
    await checkReset(page);

    await page.goto("/vocables/?tool=lineage&source=" + mappedSource);
    await expect(page.locator("#lineage_chatbotDock #chatBotInterface-panel")).toBeVisible({ timeout: toolLoadTimeoutMs });
    await expect(page.locator("#chatBotInterface-panel")).toHaveClass(/chatbot-panel-reduced/);
    await checkStyled(page);
    await page.locator("#chatBotInterface-input").fill("Answer with the single word yes.");
    await page.locator("#chatBotInterface-sendButton").click();
    await expect(page.locator("#chatBotInterface-sendButton")).toHaveAttribute("title", "Stop the answer");
    await page.locator("#chatBotInterface-sendButton").click();
    await checkFold(page);
    await screenshot(page, "chatbot-4-reduced-lineage");
    console.log("Chatbot console errors:", JSON.stringify(pageProblems.consoleErrors));
    expect(pageProblems.pageErrors).toEqual([]);
});

// MainController.onToolSelect is what a click in the tools menu runs
test("tool switch keeps one chat panel, each sending through its own route", async ({ page }) => {
    const pageProblems = watchPage(page);
    await routeMcpToTestServer(page);
    await openMappingModelerPlus(page);
    await expect(page.locator("#chatBotInterface-panel")).toHaveCount(1);

    await page.evaluate(() => MainController.onToolSelect("sls-virtual-db-creator"));
    await page.waitForFunction(() => window.VirtualDbCreator_discussion && document.getElementById("virtualDbCreator_runsDiv"), null, { timeout: toolLoadTimeoutMs });
    await page.evaluate((source) => VirtualDbCreator_discussion.showForRun(source + "_ontology"), mappedSource);
    await expect(page.locator("#chatBotInterface-panel")).toHaveCount(1);
    await expect(page.locator("#chatBotInterface-graphColumn")).toHaveCount(1);
    const vdbRequests = await askQuestion(page, "One word: what is this?", "/api/v1/ai/ontologyFromDb/revise", pageProblems, false);
    expect(vdbRequests.some((requestUrl) => requestUrl.includes("/mappingModelerPlus/chat"))).toBe(false);
    await expect(page.locator("#chatBotInterface-sendButton")).toBeEnabled({ timeout: answerTimeoutMs });
    await screenshot(page, "switch-1-vdb");

    await page.evaluate(() => MainController.onToolSelect("sls-chatbot"));
    await expect(page.locator("#chatbot-statusDiv")).toContainText("MCP tools", { timeout: toolLoadTimeoutMs });
    await expect(page.locator("#chatBotInterface-panel")).toHaveCount(1);
    await expect(page.locator("#chatBotInterface-graphColumn")).toHaveCount(0);
    const chatbotRequests = await askQuestion(page, "Answer with the single word yes.", "/api/v1/ai/complete", pageProblems, true);
    expect(chatbotRequests.some((requestUrl) => requestUrl.includes("/ontologyFromDb/revise") || requestUrl.includes("/mappingModelerPlus/chat"))).toBe(false);
    await page.locator("#chatBotInterface-sendButton").click();
    await screenshot(page, "switch-2-chatbot");

    // the chat bot needs no source: the next tool asks for one
    await page.evaluate(() => MainController.onToolSelect("MappingModelerPlus"));
    await page.getByRole("treeitem", { name: mappedSource, exact: true }).first().click();
    await expect(page.locator("#chatBotInterface-belowGraph")).toBeVisible({ timeout: toolLoadTimeoutMs });
    await expect(page.locator("#chatBotInterface-panel")).toHaveCount(1);
    const mmpRequests = await askQuestion(page, "One word: what is this database about?", "/api/v1/ai/mappingModelerPlus/chat", pageProblems, true);
    expect(mmpRequests.some((requestUrl) => requestUrl.includes("/ai/complete") || requestUrl.includes("/ontologyFromDb/revise"))).toBe(false);
    await page.locator("#chatBotInterface-sendButton").click();
    await screenshot(page, "switch-3-mmp");
    console.log("Switch console errors:", JSON.stringify(pageProblems.consoleErrors));
    expectNoLoadProblem(pageProblems);
});
