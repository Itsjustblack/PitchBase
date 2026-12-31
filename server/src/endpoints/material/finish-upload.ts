import { editorHandlers } from "@/endpoints/material/editor-handlers";
import { finishUpload } from "@/services/material/finish-upload";

export default editorHandlers({
  method: "post",
  path: "/file/:itemId/finish",
  handler: (rc, deps, owner) => finishUpload(deps, rc.user, owner, rc.params.itemId!),
});
