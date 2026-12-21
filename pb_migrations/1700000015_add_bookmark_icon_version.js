/// <reference path="../pb_data/types.d.ts" />
migrate((app) => {
  const bookmarks = app.findCollectionByNameOrId("bookmarks");
  bookmarks.fields.add(new NumberField({
    id: "field_icon_version",
    name: "iconVersion",
    required: false,
    min: 0,
    noDecimal: true,
  }));

  return app.save(bookmarks);
}, (app) => {
  const bookmarks = app.findCollectionByNameOrId("bookmarks");
  bookmarks.fields.removeByName("iconVersion");
  return app.save(bookmarks);
});
