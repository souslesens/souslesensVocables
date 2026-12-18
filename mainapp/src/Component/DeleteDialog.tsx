import { useState } from "react";
import { Button, Checkbox, Dialog, DialogActions, DialogContent, DialogContentText, DialogTitle, FormControlLabel, Stack } from "@mui/material";
import { LoadingButton } from "@mui/lab";

export type DeleteDialogCheckbox = {
    checked: boolean;
    label: string;
    onChange: (checked: boolean) => void;
};

export const sourceDeleteResourceDefaults = {
    deleteGraph: true,
    deleteIndex: true,
};

/* Shared by the user and admin source delete dialogs: the same two optional external
 * resources, checked by default. Callers reset the options when the dialog opens or
 * closes so a previous selection never leaks into the next deletion. */
export function useSourceDeleteOptions() {
    const [deleteIndex, setDeleteIndex] = useState(sourceDeleteResourceDefaults.deleteIndex);
    const [deleteGraph, setDeleteGraph] = useState(sourceDeleteResourceDefaults.deleteGraph);

    const reset = () => {
        setDeleteIndex(sourceDeleteResourceDefaults.deleteIndex);
        setDeleteGraph(sourceDeleteResourceDefaults.deleteGraph);
    };

    const checkboxes: DeleteDialogCheckbox[] = [
        { checked: deleteIndex, label: "Delete the associated Elasticsearch index", onChange: setDeleteIndex },
        { checked: deleteGraph, label: "Delete the associated RDF graph", onChange: setDeleteGraph },
    ];

    return { checkboxes, deleteGraph, deleteIndex, reset };
}

type DeleteDialogProps = {
    checkboxes?: DeleteDialogCheckbox[];
    description: string;
    isOpen: boolean;
    loading?: boolean;
    onClose: () => void;
    onDelete: () => void;
    title: string;
};

export const DeleteDialog = ({ checkboxes, description, isOpen, loading = false, onClose, onDelete, title }: DeleteDialogProps) => {
    /* Disable backdrop/Escape dismissal and guard against a second click while deleting. */
    const handleClose = () => {
        if (!loading) {
            onClose();
        }
    };

    const handleDelete = () => {
        if (loading) {
            return;
        }
        onDelete();
    };

    return (
        <Dialog aria-labelledby="delete-dialog-title" aria-describedby="delete-dialog-description" fullWidth maxWidth="sm" open={isOpen} onClose={handleClose}>
            <DialogTitle id="delete-dialog-title">{title}</DialogTitle>
            <DialogContent>
                <Stack spacing={2} sx={{ pt: 1 }}>
                    <DialogContentText id="delete-dialog-description">{description}</DialogContentText>
                    {checkboxes && (
                        <Stack spacing={1}>
                            {checkboxes.map((checkbox) => (
                                <FormControlLabel
                                    key={checkbox.label}
                                    control={<Checkbox checked={checkbox.checked} disabled={loading} onChange={(event) => checkbox.onChange(event.target.checked)} />}
                                    label={checkbox.label}
                                />
                            ))}
                        </Stack>
                    )}
                </Stack>
            </DialogContent>
            <DialogActions>
                <Button autoFocus disabled={loading} onClick={handleClose}>
                    Cancel
                </Button>
                <LoadingButton color="error" loading={loading} onClick={handleDelete} variant="contained">
                    Delete
                </LoadingButton>
            </DialogActions>
        </Dialog>
    );
};
