// This is the set of all content scripts required to make Vimium's functionality work. This file is
// imported by background pages that we want to work with Vimium's key mappings, e.g. the options
// page. This should be the same list of files as in manifest.js's content_scripts section.

import "../lib/types.js";
import "../lib/i18n.js";
import "../lib/utils.js";
import "../lib/url_utils.js";
import "../lib/keyboard_utils.js";
import "../lib/dom_utils.js";
import "../lib/rect.js";
import "../lib/handler_stack.js";
import "../lib/settings.js";
import "../lib/find_mode_history.js";
import "../lib/migemo_client.js";
import "../lib/markdown.js";

import "../content_scripts/mode.js";
import "../content_scripts/ui_component.js";
import "../content_scripts/collected_text.js";
import "../content_scripts/link_hints.js";
import "../content_scripts/headings.js";
import "../content_scripts/chosen_link.js";
import "../content_scripts/sentences.js";
import "../content_scripts/list_preview.js";
import "../content_scripts/vomnibar.js";
import "../content_scripts/scroller.js";
import "../content_scripts/marks.js";
import "../content_scripts/mode_insert.js";
import "../content_scripts/mode_find.js";
import "../content_scripts/mode_key_handler.js";
import "../content_scripts/japanese_words.js";
import "../content_scripts/expand_selection.js";
import "../content_scripts/mode_visual.js";
import "../content_scripts/jump_mode.js";
import "../content_scripts/copy_history.js";
import "../content_scripts/current_section.js";
import "../content_scripts/pace_mode.js";
import "../content_scripts/notes.js";
import "../content_scripts/translation.js";
import "../content_scripts/tab_picture.js";
import "../content_scripts/hud.js";
import "../content_scripts/fixed_elements.js";
import "../content_scripts/key_guide.js";
import "../content_scripts/mode_normal.js";
import "../content_scripts/vimium_frontend.js";
import "../content_scripts/read_page.js";
import "../content_scripts/chat_text.js";
