import { ArrowForward, Done, Close, Folder, UploadFile } from "@mui/icons-material";
import { Alert, Button, Checkbox, Dialog, DialogActions, DialogContent, DialogTitle, FormControlLabel, FormHelperText, Grid, IconButton, Stack, TextField, Typography } from "@mui/material";
import { ChangeEvent, MouseEvent, useState } from "react";

import { firstDuplicateTable, getSheetSummaries, normalizeTableName, SheetSummary, tableNameError, targetTableHelperText } from "../Excel";
import { fetchMe, VisuallyHiddenInput } from "../Utils";

type UploadCSVModalProps = {
    apiUrl: string;
    databaseId: string;
    databaseName: string;
    onClose: () => void;
};

export const UploadCSVModal = ({ apiUrl, databaseId, databaseName, onClose }: UploadCSVModalProps) => {
    // The Python API handles Excel; the local fallback route only handles CSV.
    const isPythonApi = apiUrl !== "/";
    const isXlsx = (selected: File | null): boolean => selected?.name.toLowerCase().endsWith(".xlsx") ?? false;
    const [open, setOpen] = useState(false);
    const [file, setFile] = useState<File | null>(null);
    const [table, setTable] = useState("");
    const [delimiter, setDelimiter] = useState(",");
    const [sheets, setSheets] = useState<SheetSummary[]>([]);
    const [selectedSheets, setSelectedSheets] = useState<Set<string>>(new Set());
    const [targets, setTargets] = useState<Record<string, string>>({});
    const [sheetsLoading, setSheetsLoading] = useState(false);
    const [errorMessage, setErrorMessage] = useState("");
    const [successMessage, setSuccessMessage] = useState("");
    const [loading, setLoading] = useState(false);

    const handleOpen = () => {
        setErrorMessage("");
        setSuccessMessage("");
        setFile(null);
        setTable("");
        setDelimiter(",");
        setSheets([]);
        setSelectedSheets(new Set());
        setTargets({});
        setOpen(true);
    };

    const handleClose = () => {
        setOpen(false);
        onClose();
    };

    const setTarget = (sheetName: string, value: string) => {
        setTargets((prev) => ({ ...prev, [sheetName]: value }));
    };

    const toggleSheet = (sheetName: string) => {
        setSelectedSheets((prev) => {
            const next = new Set(prev);
            if (next.has(sheetName)) {
                next.delete(sheetName);
            } else {
                next.add(sheetName);
            }
            return next;
        });
    };

    // Blocking validation for the multi-sheet branch, matching the server's rules.
    const workbookError = (): string | null => {
        const selected = sheets.filter((sheet) => selectedSheets.has(sheet.name));
        if (selected.length === 0) {
            return "Please select at least one sheet to import.";
        }
        for (const { name } of selected) {
            const error = tableNameError(targets[name]);
            if (error) {
                return error;
            }
        }
        const duplicate = firstDuplicateTable(selected, targets);
        if (duplicate) {
            return `Multiple sheets target the same table "${duplicate}"; choose distinct target table names.`;
        }
        return null;
    };

    const handleFileChange = async (event: ChangeEvent<HTMLInputElement>) => {
        const selectedFile = event.currentTarget.files?.[0] ?? null;
        setFile(selectedFile);
        if (!selectedFile) {
            return;
        }
        if (isXlsx(selectedFile)) {
            if (!isPythonApi) {
                setErrorMessage("Excel multi-sheet import is unavailable: the local fallback only handles CSV.");
                return;
            }
            setErrorMessage("");
            setSheetsLoading(true);
            try {
                const summaries = await getSheetSummaries(selectedFile);
                setSheets(summaries);
                setSelectedSheets(new Set(summaries.filter((s) => s.rowCount > 0).map((s) => s.name)));
                setTargets(Object.fromEntries(summaries.map((s) => [s.name, normalizeTableName(s.name)])));
            } catch (reason) {
                setErrorMessage((reason as Error).message);
            } finally {
                setSheetsLoading(false);
            }
            return;
        }
        // CSV path tracks the single table and delimiter fields.
        setSheets([]);
        setSelectedSheets(new Set());
        setTargets({});
        setTable(selectedFile.name.replace(/\.[^.]+$/, ""));
    };

    const handleSubmit = async (event: MouseEvent) => {
        event.preventDefault();
        if (!file) {
            setErrorMessage(isPythonApi ? "Please select a CSV or Excel file" : "Please select a CSV file");
            return;
        }
        if (isXlsx(file) && !isPythonApi) {
            setErrorMessage("Excel multi-sheet import is unavailable: the local fallback only handles CSV.");
            return;
        }
        if (workbookOpen && sheets.length === 0) {
            setErrorMessage("Could not read the workbook; select a valid .xlsx file.");
            return;
        }
        if (sheets.length > 0) {
            const reason = workbookError();
            if (reason) {
                setErrorMessage(reason);
                return;
            }
        } else if (!workbookOpen && !table) {
            setErrorMessage("Please provide a table name");
            return;
        }

        setLoading(true);
        setErrorMessage("");
        setSuccessMessage("");

        try {
            const { user } = await fetchMe();
            const formData = new FormData();
            formData.append("data", file);
            formData.append("database", databaseId);
            if (sheets.length > 0) {
                const selected = sheets.filter((sheet) => selectedSheets.has(sheet.name));
                selected.forEach((sheet) => formData.append("sheets", sheet.name));
                // Only send targets that override the server-side default normalization.
                const sheetTables: Record<string, string> = {};
                selected.forEach((sheet) => {
                    if (targets[sheet.name] !== normalizeTableName(sheet.name)) {
                        sheetTables[sheet.name] = targets[sheet.name];
                    }
                });
                formData.append("sheet_tables", JSON.stringify(sheetTables));
            } else {
                formData.append("table", table);
                formData.append("delimiter", delimiter);
            }

            const response = await fetch(`${apiUrl}api/v1/csv-to-db`, {
                method: "POST",
                headers: { Authorization: `Bearer ${user.token}` },
                body: formData,
            });

            if (response.status !== 200) {
                let reason = "Internal server error";
                try {
                    const json = (await response.json()) as { detail?: string; error?: string; message?: string };
                    reason = json.detail ?? json.error ?? json.message ?? reason;
                } catch {
                    reason = response.statusText || reason;
                }
                throw new Error(reason);
            }

            if (sheets.length > 0) {
                const json = (await response.json()) as { tables?: string[] };
                const tables = json.tables ?? [];
                setSuccessMessage(tables.length > 0 ? `Data uploaded to tables ${tables.join(", ")}` : "Data uploaded successfully.");
            } else {
                setSuccessMessage(`Data uploaded to table ${table}`);
            }
        } catch (err) {
            setErrorMessage((err as Error).message);
        } finally {
            setLoading(false);
        }
    };

    const workbookOpen = isXlsx(file) && isPythonApi;

    return (
        <>
            <IconButton color="primary" onClick={handleOpen} title="Upload CSV data into a database table">
                <UploadFile />
            </IconButton>
            <Dialog fullWidth={true} maxWidth="md" onClose={handleClose} open={open} PaperProps={{ component: "form" }}>
                <DialogTitle id="contained-modal-title-vcenter">{`Upload CSV${isPythonApi ? " or Excel" : ""} to ${databaseName}`}</DialogTitle>
                <DialogContent sx={{ mt: 1 }}>
                    <Stack spacing={2} useFlexGap>
                        {errorMessage ? (
                            <Alert variant="filled" severity="error">
                                {errorMessage}
                            </Alert>
                        ) : null}
                        {successMessage ? (
                            <Alert variant="filled" severity="success">
                                {successMessage}
                            </Alert>
                        ) : null}
                        <Stack spacing={1} sx={{ pt: 1 }}>
                            <Button color="info" component="label" disabled={loading || sheetsLoading} fullWidth role={undefined} startIcon={<Folder />} tabIndex={-1} variant="outlined">
                                {file ? file.name : `Select a CSV${isPythonApi ? " or Excel" : ""} file…`}
                                <VisuallyHiddenInput
                                    onChange={handleFileChange}
                                    type="file"
                                    accept={isPythonApi ? ".csv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" : ".csv,text/csv"}
                                />
                            </Button>
                            {workbookOpen ? (
                                <Stack spacing={2}>
                                    <Typography variant="body2" color="text.secondary">
                                        Select the sheets to import; each one is loaded into the destination table on its right.
                                    </Typography>
                                    {sheetsLoading ? <FormHelperText sx={{ mx: 0 }}>Loading sheets…</FormHelperText> : null}
                                    {!sheetsLoading ? (
                                        <Grid container spacing={2}>
                                            <Grid item xs={5}>
                                                <Typography variant="subtitle2">Excel sheets ({sheets.length})</Typography>
                                            </Grid>
                                            <Grid item xs={1} sx={{ textAlign: "center" }}>
                                                <ArrowForward fontSize="small" />
                                            </Grid>
                                            <Grid item xs={6}>
                                                <Typography variant="subtitle2">Destination tables</Typography>
                                            </Grid>
                                        </Grid>
                                    ) : null}
                                    {sheets.map((sheet) => (
                                        <Grid key={sheet.name} alignItems="flex-start" container spacing={2}>
                                            <Grid item xs={5}>
                                                <FormControlLabel
                                                    control={<Checkbox checked={selectedSheets.has(sheet.name)} disabled={loading || sheetsLoading} onChange={() => toggleSheet(sheet.name)} />}
                                                    label={`${sheet.name} (${sheet.rowCount} rows)`}
                                                />
                                            </Grid>
                                            <Grid item xs={1} sx={{ textAlign: "center", pt: 0.5 }}>
                                                <ArrowForward fontSize="small" color="action" />
                                            </Grid>
                                            <Grid item xs={6}>
                                                <TextField
                                                    error={selectedSheets.has(sheet.name) && !!tableNameError(targets[sheet.name])}
                                                    fullWidth
                                                    helperText={targetTableHelperText(selectedSheets.has(sheet.name), targets[sheet.name] ?? "")}
                                                    label="Target table"
                                                    onChange={(event) => setTarget(sheet.name, event.target.value)}
                                                    size="small"
                                                    value={targets[sheet.name] ?? ""}
                                                />
                                            </Grid>
                                        </Grid>
                                    ))}
                                </Stack>
                            ) : (
                                <>
                                    <TextField fullWidth id="table" label="Table" onChange={(event) => setTable(event.target.value)} required value={table} />
                                    <TextField disabled={isXlsx(file)} fullWidth id="delimiter" label="Delimiter" onChange={(event) => setDelimiter(event.target.value)} value={delimiter} />
                                </>
                            )}
                        </Stack>
                    </Stack>
                </DialogContent>
                <DialogActions>
                    <Button color="primary" disabled={loading || sheetsLoading} onClick={handleSubmit} startIcon={<Done />} type="submit" variant="contained">
                        Submit
                    </Button>
                    <Button color="error" onClick={handleClose} startIcon={<Close />} variant="outlined">
                        Cancel
                    </Button>
                </DialogActions>
            </Dialog>
        </>
    );
};
