import { AgentTool } from "#tools/models.js";
import fileDelete from "./delete.js";
import fileEdit from "./edit.js";
import fileList from "./list.js";
import fileRead from "./read.js";
import fileSearch from "./search.js";
import fileWrite from "./write.js";

export default {
  list_files: fileList,
  search_files: fileSearch,
  read_file: fileRead,
  write_file: fileWrite,
  edit_file: fileEdit,
  delete_file: fileDelete,
} as Record<string, AgentTool>;
