import { SyntheticEvent, useState, useRef, ChangeEvent } from "react";
import {
    Alert,
    Box,
    Button,
    Chip,
    CircularProgress,
    IconButton,
    Link,
    Paper,
    Snackbar,
    Stack,
    styled,
    Table,
    TableBody,
    TableCell,
    TableContainer,
    TableHead,
    TableRow,
    TableSortLabel,
    TextField,
    Tooltip,
} from "@mui/material";
import MenuItem from "@mui/material/MenuItem";
import { green, pink, grey } from "@mui/material/colors";
import { Circle, Delete, Download, Edit } from "@mui/icons-material";

import CsvDownloader from "react-csv-downloader";
import { Datas } from "react-csv-downloader/dist/esm/lib/csv";
import { failure, SRD, success } from "srd";

import { useModel } from "../Admin";
import { deleteSource, getGraphSize, saveSource, ServerSource, ServerSourceSchema } from "../Source";
import { writeLog } from "../Log";
import { joinWhenArray, humanizeSize, cleanUpText, jsonToDownloadUrl } from "../Utils";
import { DeleteDialog, useSourceDeleteOptions } from "./DeleteDialog";
import { SourcesDialog } from "./SourcesDialog";
import { configEditorTableContainerSx } from "./configEditorStyles";

type OrderBy = "name" | "graphUri" | "graphSize" | "group";

const SourcesTable = () => {
    const { model, updateModel } = useModel();
    const [filteringChars, setFilteringChars] = useState("");
    const [orderBy, setOrderBy] = useState<OrderBy>("name");
    const [order, setOrder] = useState<Order>("asc");

    const [snackOpen, setSnackOpen] = useState(false);
    const [snackMessages, setSnackMessages] = useState(new Set());
    const [snackSeverity, setSnackSeverity] = useState<"info" | "warning" | "error" | undefined>(undefined);

    const [openModal, setOpenModal] = useState(false);
    const [editModal, setEditModal] = useState(false);
    const [selectedSource, setSelectedSource] = useState<ServerSource | null>(null);

    const [deleteDialog, setDeleteDialog] = useState<{ open: boolean; source: ServerSource | null }>({ open: false, source: null });
    const [deleting, setDeleting] = useState(false);
    const { checkboxes: deleteCheckboxes, deleteGraph, deleteIndex, reset: resetDeleteOptions } = useSourceDeleteOptions();

    const searchInputRef = useRef<HTMLInputElement | null>(null);

    type Order = "asc" | "desc";

    function handleRequestSort(property: OrderBy) {
        const isAsc = orderBy === property && order === "asc";
        setOrder(isAsc ? "desc" : "asc");
        setOrderBy(property);
    }

    const me = SRD.withDefault("", model.me);
    const indices = SRD.withDefault(null, model.indices);
    const graphs = SRD.withDefault(null, model.graphs);

    const reformatSource = (sources: ServerSource[]) => {
        const mapSources = sources.map((s: ServerSource) => [s.name, s]);
        return Object.fromEntries(mapSources as [string, ServerSource][]);
    };

    const checkSource = (source: ServerSource) => {
        try {
            ServerSourceSchema.parse(source);
        } catch (error: unknown) {
            const message = `La source ${source.name} est invalide: ${error as Error}`;
            return { status: false, message: message };
        }
        return { status: true, message: "ok" };
    };

    const handleOpenDeleteDialog = (source: ServerSource) => {
        resetDeleteOptions();
        setDeleteDialog({ open: true, source: source });
    };

    const handleCloseDeleteDialog = () => {
        resetDeleteOptions();
        setDeleteDialog({ open: false, source: null });
    };

    const handleDeleteSource = async () => {
        const source = deleteDialog.source;
        if (source === null) {
            return;
        }
        setDeleting(true);
        try {
            const response = await deleteSource(source, { deleteIndex: deleteIndex, deleteGraph: deleteGraph });
            if (response.status === 200) {
                const receivedSources = response.message as ServerSource[];
                window.Config.sources = reformatSource(receivedSources);
                updateModel({ type: "sources", payload: success(receivedSources) });
                void writeLog(me, "ConfigEditor", "delete", source.name);
            } else {
                updateModel({ type: "sources", payload: failure(response.message as string) });
            }
            handleCloseDeleteDialog();
        } finally {
            setDeleting(false);
        }
    };

    const handleUpdateSource = async (source: ServerSource) => {
        const response = await saveSource(source, editModal);
        setOpenModal(false);

        if (response.status === 200) {
            const receivedSources = response.message as ServerSource[];
            window.Config.sources = reformatSource(receivedSources);
            updateModel({ type: "sources", payload: success(receivedSources) });
            void writeLog(me, "ConfigEditor", editModal ? "edit" : "create", source.name);
            setSnackSeverity("info");
            setSnackMessages(new Set([`source ${source.name} is created`]));
            setSnackOpen(true);
        } else {
            updateModel({ type: "sources", payload: failure(response.message as string) });
        }
    };

    const handleOpenModal = (source: ServerSource | null = null, editMode: boolean = false) => {
        setEditModal(editMode);
        setSelectedSource(source);
        setOpenModal(true);
    };

    const handleSnackbarClose = (_event: SyntheticEvent | Event, reason?: string) => {
        if (reason === "clickaway") {
            return;
        }
        setSnackOpen(false);
        setSnackMessages(new Set());
    };

    const handleAddFilter = (event: ChangeEvent<HTMLInputElement>) => {
        const content = filteringChars ? `${filteringChars} ` : "";
        setFilteringChars(`${content}${event.target.value}:`);
        setTimeout(() => {
            searchInputRef?.current?.focus();
        }, 100);
    };

    const filterSearchBar = (source: ServerSource, searchEntry: string) => {
        // extract group:xxx from searchEntry
        const groups: string[] = [];
        const strElems: string[] = [];
        const splitedInput = searchEntry.split(/[ ]+/);
        splitedInput.forEach((input) => {
            if (input.startsWith("group:")) {
                groups.push(...input.replace("group:", "").split(","));
            } else {
                strElems.push(input);
            }
        });

        const filteredSourcesByGroups = cleanUpText(source.group).includes(cleanUpText(groups.join(" ")));
        const filteredSourcesByText = cleanUpText(source.name).includes(cleanUpText(strElems.join(" ")));

        return filteredSourcesByText && filteredSourcesByGroups;
    };

    const handleUploadSource = async (sourceFiles: FileList | null) => {
        if (sourceFiles && sourceFiles !== undefined && sourceFiles?.length > 0) {
            try {
                const source = JSON.parse(await sourceFiles[0].text()) as ServerSource;
                // check name
                const existingSourcesName: string[] = SRD.withDefault([], model.sources).map((source) => source.name);
                if (existingSourcesName.includes(source.name)) {
                    setSnackOpen(true);
                    setSnackSeverity("error");
                    setSnackMessages((msg) => new Set(msg).add(`La source ${source.name} existe déjà`));
                }
                // remove unknown imports
                const imports: string[] = [];
                source.imports.forEach((imp) => {
                    if (existingSourcesName.includes(imp)) {
                        imports.push(imp);
                    } else {
                        setSnackOpen(true);
                        setSnackSeverity("warning");
                        setSnackMessages((msg) => new Set(msg).add(`L'import ${imp} n'existe pas`));
                    }
                });
                source.imports = imports;
                handleOpenModal(source);
            } catch (error) {
                if (error instanceof SyntaxError && error.message.includes("JSON.parse")) {
                    setSnackMessages((msg) => new Set(msg).add(`Invalid JSON: ${error.message}`));
                } else {
                    setSnackMessages((msg) => new Set(msg).add(`Not a JSON file`));
                }
                setSnackOpen(true);
                setSnackSeverity("error");
                console.error(error);
                return;
            }
        }
    };

    const renderSources = SRD.match(
        {
            notAsked: () => <p>Let&apos;s fetch some data!</p>,
            loading: () => (
                <Box sx={{ display: "flex", justifyContent: "center", p: 4 }}>
                    <CircularProgress />
                </Box>
            ),
            failure: (msg: string) => (
                <Alert variant="filled" severity="error" sx={{ m: 4 }}>
                    {`${msg}. Please, reload this page.`}
                </Alert>
            ),
            success: (gotSources: ServerSource[]) => {
                const datas = gotSources.map((source) => {
                    const { sparql_server, dataSource, predicates, imports, taxonomyPredicates, isDraft, editable, allowIndividuals, ...restOfProperties } = source;
                    const processedData = {
                        ...restOfProperties,
                        editable: editable ? "Editable" : "Not Editable",
                        isDraft: isDraft ? "IsDraft" : "Not a draft",
                        allowIndividuals: allowIndividuals ? "allowIndividuals" : "Not allowIndividuals",
                        imports: joinWhenArray(imports),
                        taxonomyPredicates: joinWhenArray(taxonomyPredicates),
                    };

                    const sanitizeValue = (value: unknown) => (typeof value === "string" ? value.replace("\n", " ").replace(/\t/g, " ") : value);

                    const sanitizedData = Object.fromEntries(Object.entries(processedData).map(([key, value]) => [key, sanitizeValue(value)]));

                    return { ...sanitizedData };
                });
                const sortedSources: ServerSource[] = gotSources.slice().sort((a, b) => {
                    if (orderBy == "graphSize") {
                        const left_n: number = getGraphSize(a, graphs);
                        const right_n: number = getGraphSize(b, graphs);
                        return order === "asc" ? left_n - right_n : right_n - left_n;
                    } else {
                        const left: string = a[orderBy] || ("" as string);
                        const right: string = b[orderBy] || ("" as string);
                        return order === "asc" ? left.localeCompare(right) : right.localeCompare(left);
                    }
                });

                return (
                    <Stack direction="column" spacing={{ xs: 1 }} sx={{ m: 2 }} useFlexGap>
                        <Snackbar autoHideDuration={15000} open={snackOpen} onClose={handleSnackbarClose}>
                            <Alert onClose={handleSnackbarClose} severity={snackSeverity} sx={{ width: "100%" }}>
                                {Array.from(snackMessages).map((msg) => (
                                    <>
                                        {msg}
                                        <br />
                                    </>
                                ))}
                            </Alert>
                        </Snackbar>
                        <Stack direction="row">
                            <TextField size="small" sx={{ width: "100px" }} select id="filter-sources" label="Filters" value="" onChange={handleAddFilter}>
                                <MenuItem value="group">group:</MenuItem>
                            </TextField>
                            <TextField
                                size="small"
                                sx={{ flex: 1 }}
                                inputRef={searchInputRef}
                                value={filteringChars}
                                inputProps={{ autoComplete: "off", startAdornment: <Circle /> }}
                                label="Search sources"
                                id="search-sources"
                                onChange={(event) => {
                                    setFilteringChars(event.target.value);
                                }}
                            />
                        </Stack>
                        <TableContainer sx={configEditorTableContainerSx} component={Paper}>
                            <Table stickyHeader size="small" sx={{ tableLayout: "fixed", width: "100%" }}>
                                <TableHead>
                                    <TableRow>
                                        <TableCell style={{ fontWeight: "bold", width: "22%" }}>
                                            <TableSortLabel active={orderBy === "name"} direction={order} onClick={() => handleRequestSort("name")}>
                                                Name
                                            </TableSortLabel>
                                        </TableCell>
                                        <TableCell style={{ fontWeight: "bold", width: "22%" }}>
                                            <TableSortLabel active={orderBy === "graphUri"} direction={order} onClick={() => handleRequestSort("graphUri")}>
                                                Graph URI
                                            </TableSortLabel>
                                        </TableCell>
                                        <TableCell align="center" style={{ fontWeight: "bold", width: "8%" }}>
                                            <TableSortLabel active={orderBy === "graphSize"} direction={order} onClick={() => handleRequestSort("graphSize")}>
                                                <Stack direction="column" spacing={0} sx={{ alignItems: "center", lineHeight: 1.2 }} useFlexGap>
                                                    <div>Graph Size</div>
                                                </Stack>
                                            </TableSortLabel>
                                        </TableCell>
                                        <TableCell align="center" style={{ fontWeight: "bold", width: "30%" }}>
                                            <TableSortLabel active={orderBy === "group"} direction={order} onClick={() => handleRequestSort("group")}>
                                                Group
                                            </TableSortLabel>
                                        </TableCell>
                                        <TableCell align="center" style={{ fontWeight: "bold", width: "4%", whiteSpace: "nowrap" }}>
                                            Data
                                        </TableCell>
                                        <TableCell align="center" style={{ fontWeight: "bold", width: "14%", whiteSpace: "nowrap" }}>
                                            Actions
                                        </TableCell>
                                    </TableRow>
                                </TableHead>
                                <TableBody sx={{ "& .MuiTableCell-body": { py: "20px" } }}>
                                    {sortedSources
                                        .filter((source) => {
                                            return filterSearchBar(source, filteringChars);
                                        })
                                        .map((source) => {
                                            const haveIndices = indices ? indices.includes(source.name.toLowerCase()) : false;
                                            const graphInfo = graphs?.find((g) => g.name === source.graphUri);
                                            const haveGraphs = graphInfo !== undefined;
                                            const validity = checkSource(source);
                                            return (
                                                <TableRow key={source.name}>
                                                    <TableCell sx={{ overflowWrap: "anywhere" }}>{source.name}</TableCell>
                                                    <TableCell>
                                                        {validity.status ? (
                                                            <Link href={source.graphUri} target="_blank" sx={{ overflowWrap: "anywhere" }}>
                                                                {source.graphUri}
                                                            </Link>
                                                        ) : (
                                                            <Alert severity="error">{validity.message}</Alert>
                                                        )}
                                                    </TableCell>
                                                    <TableCell align="center">{humanizeSize(getGraphSize(source, graphs))}</TableCell>
                                                    <TableCell align="center">{source.group ? <Chip label={source.group} size="small" /> : ""}</TableCell>
                                                    <TableCell align="center">
                                                        <Stack direction="row" justifyContent="center" useFlexGap>
                                                            <Tooltip title="RDF Graph">
                                                                <Circle sx={{ color: graphs !== null ? (haveGraphs ? green[500] : pink[500]) : grey[500] }} />
                                                            </Tooltip>
                                                            <Tooltip title="ElasticSearch indices">
                                                                <Circle sx={{ color: indices !== null ? (haveIndices ? green[500] : pink[500]) : grey[500] }} />
                                                            </Tooltip>
                                                        </Stack>
                                                    </TableCell>
                                                    <TableCell align="center">
                                                        <Stack direction="row" justifyContent="center" spacing={0.5} useFlexGap>
                                                            <IconButton
                                                                color="primary"
                                                                sx={{
                                                                    // FIXME Need to override the jquery css
                                                                    color: "rgb(25, 118, 210) !important",
                                                                    padding: "5px",
                                                                }}
                                                                title={"Download JSON"}
                                                                href={createSingleSourceDownloadUrl(
                                                                    // TODO fix typing
                                                                    (model.sources as unknown as Record<string, ServerSource[]>)["data"],
                                                                    source.name,
                                                                )}
                                                                download={`source${source.name}.json`}
                                                            >
                                                                <Download />
                                                            </IconButton>
                                                            <IconButton
                                                                aria-label="edit"
                                                                color="primary"
                                                                onClick={() => handleOpenModal(source, true)}
                                                                size="small"
                                                                title={"Edit Repository"}
                                                                sx={{ padding: "5px" }}
                                                            >
                                                                <Edit />
                                                            </IconButton>
                                                            <IconButton aria-label="delete" color="error" onClick={() => handleOpenDeleteDialog(source)} size="small">
                                                                <Delete />
                                                            </IconButton>
                                                        </Stack>
                                                    </TableCell>
                                                </TableRow>
                                            );
                                        })}
                                </TableBody>
                            </Table>
                        </TableContainer>
                        <Stack direction="row" justifyContent="center" spacing={{ xs: 1 }} useFlexGap>
                            <Button
                                variant="outlined"
                                sx={{
                                    // FIXME Need to override the jquery css
                                    color: "rgb(25, 118, 210) !important",
                                }}
                                href={createSourcesDownloadUrl(
                                    // TODO fix typing
                                    (model.sources as unknown as Record<string, ServerSource[]>)["data"],
                                )}
                                download={"sources.json"}
                            >
                                Download JSON
                            </Button>
                            <CsvDownloader separator="&#9;" filename="sources" extension=".tsv" datas={datas as Datas}>
                                <Button variant="outlined">Download CSV</Button>
                            </CsvDownloader>
                            <Button color="primary" onClick={() => handleOpenModal()} variant="contained">
                                {"Create Source"}
                            </Button>
                            <SourcesDialog
                                edit={editModal}
                                me={me}
                                onClose={() => setOpenModal(false)}
                                onSubmit={handleUpdateSource}
                                open={openModal}
                                selectedSource={selectedSource}
                                sources={sortedSources}
                            />
                            <DeleteDialog
                                checkboxes={deleteCheckboxes}
                                description={"The source will be erased from this instance. Are you sure?"}
                                onClose={handleCloseDeleteDialog}
                                onDelete={handleDeleteSource}
                                isOpen={deleteDialog.open}
                                loading={deleting}
                                title={`Delete ${deleteDialog.source?.name ?? ""}`}
                            />
                            <Button component="label" variant="contained" tabIndex={-1}>
                                Upload Source file
                                <VisuallyHiddenInput type="file" onChange={(event) => handleUploadSource(event.target.files)} multiple />
                            </Button>
                        </Stack>
                    </Stack>
                );
            },
        },
        model.sources,
    );

    return renderSources;
};

const VisuallyHiddenInput = styled("input")({
    clip: "rect(0 0 0 0)",
    clipPath: "inset(50%)",
    height: 1,
    overflow: "hidden",
    position: "absolute",
    bottom: 0,
    left: 0,
    whiteSpace: "nowrap",
    width: 1,
});

function createSourcesDownloadUrl(sources: ServerSource[]): string {
    const sourcesObject: Record<string, ServerSource> = {};
    for (const s of sources) {
        sourcesObject[s.name] = s;
    }
    return jsonToDownloadUrl(sourcesObject);
}

function createSingleSourceDownloadUrl(sources: ServerSource[], sourceName: string): string {
    const source = sources.find((s) => s.name === sourceName);
    if (source) {
        return jsonToDownloadUrl(source);
    } else {
        return "";
    }
}

const enum Type {
    UserClickedModal,
    UserUpdatedField,
    ResetSource,
    UserAddedGraphUri,
    UserClickedCheckBox,
    UserUpdatedPredicates,
    UserClickedAddDataSource,
    UserUpdatedDataSource,
    UserUpdatedsparql_server,
}

const enum Mode {
    Creation,
    Edition,
}

export type Msg_ =
    | { type: Type.UserClickedModal; payload: boolean }
    | { type: Type.UserUpdatedField; payload: { fieldname: string; newValue: string | string[] } }
    | { type: Type.ResetSource; payload: Mode }
    | { type: Type.UserAddedGraphUri; payload: string }
    | { type: Type.UserClickedCheckBox; payload: { checkboxName: string; value: boolean } }
    | { type: Type.UserUpdatedPredicates; payload: { broaderPredicate: string; lang: string } }
    | { type: Type.UserClickedAddDataSource; payload: boolean }
    | {
          type: Type.UserUpdatedDataSource;
          payload: { type: string; table_schema: string; connection: string; dbName: string; local_dictionary: { table: string; labelColumn: string; idColumn: string } | null };
      }
    | { type: Type.UserUpdatedsparql_server; payload: { url: string; method: string; headers: { key: string; value: string }[] } };

export { SourcesTable, Type, Mode };
