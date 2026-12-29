// This runs at the end of a page's body, so that the page is never shown in English first.
document.documentElement.lang = I18n.get("language");
I18n.fillPage();
