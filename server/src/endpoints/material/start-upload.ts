import { editorHandlers } from "@/endpoints/material/editor-handlers";
import { startUpload } from "@/services/material/start-upload";

export default editorHandlers({
  method: "post",
  path: "/file/start",
  handler: (rc, deps, owner) => startUpload(deps, rc.user, owner, rc.body),
});
