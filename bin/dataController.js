import fs from "fs";
import path from "path";
import async from "async";
import csvCrawler from "../bin/_csvCrawler.js";

import { fileURLToPath } from "url";
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

var DataController = {
    dataDirPath: path.resolve(__dirname, "../data"),
    pathOutsideDataError: "path outside the data folder",
    fileQueues: {},

    /**
     * Runs the reads and writes of a file one after the other, in their order of arrival
     * @param {string} filePath - absolute path of the file
     * @param {(callback: Function) => void} fileOperation - read or write to run
     * @param {Function} callback - called with the result of the operation
     */
    runInFileQueue: function (filePath, fileOperation, callback) {
        if (!DataController.fileQueues[filePath]) {
            var fileQueue = async.queue(function (queuedOperation, callbackQueue) {
                queuedOperation(callbackQueue);
            }, 1);
            fileQueue.drain(function () {
                delete DataController.fileQueues[filePath];
            });
            DataController.fileQueues[filePath] = fileQueue;
        }
        DataController.fileQueues[filePath].push(fileOperation, callback);
    },

    /**
     * Resolves a path given relative to `data`, refusing any path that leaves it
     * @param {string} pathUnderData - path relative to `data`, as sent by the client
     * @returns {string | null} absolute path, or null when it does not stay under `data`
     */
    resolvePathUnderData: function (pathUnderData) {
        // join, not resolve: a leading "/" sent by the client stays relative to data
        var resolvedPath = path.join(DataController.dataDirPath, pathUnderData);
        var isDataDir = resolvedPath === DataController.dataDirPath;
        var isUnderDataDir = resolvedPath.startsWith(DataController.dataDirPath + path.sep);
        if (!isDataDir && !isUnderDataDir) {
            return null;
        }
        return resolvedPath;
    },

    /**
     * Gets the list of files in a sub-directory of `data`
     * @param {string} dir - directory in which to look for files
     * @param {(err: NodeJS.ErrnoException | null, data: string[] | null) => void} callback -
     *   function to be called once the file has been saved
     */
    getFilesList: function (dir, callback) {
        var dirPath = DataController.resolvePathUnderData(dir + "");
        if (!dirPath) {
            return callback(DataController.pathOutsideDataError);
        }
        if (!fs.existsSync(dirPath)) {
            return callback(null, null);
        }

        fs.readdir(dirPath, function (err, result) {
            return callback(err, result);
        });
    },

    /**
     * Saves a file in a sub-directory of `data`
     * @param {string} dir - directory the file must be saved in
     * @param {string} fileName - name of the file to create
     * @param {string} data - file content
     * @param {(err: NodeJS.ErrnoException | null, data: "file saved" | null) => void} callback -
     *   function to be called once the file has been saved
     */
    saveDataToFile: function (dir, fileName, data, callback) {
        var filePath = DataController.resolvePathUnderData(dir + "/" + fileName);
        if (!filePath) {
            return callback(DataController.pathOutsideDataError);
        }
        if (fileName.indexOf(".png") > -1) {
            const jsonData = JSON.parse(data);

            // Décoder les données Base64
            const base64Data = jsonData.data;

            // Convertir les données Base64 en buffer
            const bufferData = Buffer.from(base64Data, "base64");
            data = bufferData;
        }
        var writeOperation = function (callbackOperation) {
            fs.writeFile(filePath, data, {}, callbackOperation);
        };
        DataController.runInFileQueue(filePath, writeOperation, function (err) {
            return callback(err, "file saved");
        });
    },

    /**
     * Reads a file in a sub-directory of `data`
     * @param {string} dir - directory path under data
     * @param {string} fileName - name of the file to read
     * @param {(err: Error | string | null, data: string | null) => void} callback -
     *   function to be called with the file content as second argument
     */
    readFile: function (dir, fileName, callback) {
        var filePath = DataController.resolvePathUnderData(dir + "/" + fileName);
        if (!filePath) {
            return callback(DataController.pathOutsideDataError);
        }
        var readOperation = function (callbackOperation) {
            if (!fs.existsSync(filePath)) {
                return callbackOperation("file does not exist", null);
            }
            fs.readFile(filePath, function (err, result) {
                var data = "" + result;
                return callbackOperation(err, data);
            });
        };
        DataController.runInFileQueue(filePath, readOperation, callback);
    },

    /**
     * Deletes a file in a sub-directory of `data`
     * @param {string} dir - directory path under data
     * @param {string} fileName - name of the file to delete
     * @param {(err: NodeJS.ErrnoException | null, data: string | null) => void} callback -
     *   function to be called once the file has been deleted
     */
    deleteFile: function (dir, fileName, callback) {
        var filePath = DataController.resolvePathUnderData(dir + "/" + fileName);
        if (!filePath) {
            return callback(DataController.pathOutsideDataError);
        }
        if (!fs.existsSync(filePath)) {
            return callback("file does not exist");
        }
        fs.unlink(filePath, function (err) {
            return callback(err, "file deleted");
        });
    },

    /**
     * Create a directory in a sub-directory of `data`
     * @param {string} dir - directory path under data
     * @param {string} newDirName - name of the directory to create
     * @param {(err: Error | string | null, data: "dir created" | null) => void} callback -
     *   function to be called after dir creation
     */
    createDirectory: function (dir, newDirName, callback) {
        const dirPath = DataController.resolvePathUnderData(dir + "/" + newDirName);
        if (!dirPath) {
            return callback(DataController.pathOutsideDataError);
        }
        fs.mkdir(dirPath, { recursive: false }, function (err) {
            return callback(err, "dir created");
        });
    },

    /**
     * @typedef {Object} ReadCsvOptions
     * @prop {number=} lines - only read the first `lines` lines of the file
     */

    /**
     * @typedef {Object} ReadCsvResult
     * @prop {string[]} headers - name of the columns
     * @prop {Record<string, string>[]} data - rows as objects with column names as keys
     */

    /**
     * Reads a file in the data directory
     * @param {string} dir - directory path under data
     * @param {string} fileName - name of the file to read
     * @param {ReadCsvOptions| undefined} options -
     * @param {(err: Error | string | null, result: ReadCsvResult | null) => void} callback -
     *   function to be called with the file content as second argument
     */
    readCsv: function (dir, fileName, options, callback) {
        if (!options) {
            options = {};
        }

        var filePath = DataController.resolvePathUnderData(dir + "/" + fileName);
        if (!filePath) {
            return callback(DataController.pathOutsideDataError);
        }
        if (false && !fs.existsSync(filePath)) {
            return callback("file " + filePath + "does not exist", null);
        }
        csvCrawler.readCsv({ filePath: filePath }, options.lines || 1000000, function (err, result) {
            if (err) {
                return callback(err, null);
            }
            var data = result.data;
            var headers = result.headers;
            return callback(null, { headers: headers, data: data });
        });
    },
};

export default DataController;
//DataController.getFilesList("graphs")
//DataController.saveDataToFile("graphs","requirementsGraphXX.json","sdfgdfgdgdfgdf")
