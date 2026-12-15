import { createUploadApp } from "./upload-app-common";

interface Database {
    id?: string;
    name: string;
}

interface UploadFormData {
    displayForm: "database" | "file" | "";
    currentSource: string;
    selectedDatabase: Database;
    selectedFiles: string[];
}

declare global {
    interface Window {
        Semantizer: {
            uploadFormData: UploadFormData;
            createDataBaseSourceMappings: () => void;
            createCsvSourceMappings: () => void;
            createApp: (uploadFormData?: UploadFormData) => void;
        };
    }
}

createUploadApp({
    namespaceObject: window.Semantizer,
    containerId: "mount-semantizer-upload-app-here",
    databaseConfig: {
        valueKey: "database",
        databaseValueType: "object",
    },
});
