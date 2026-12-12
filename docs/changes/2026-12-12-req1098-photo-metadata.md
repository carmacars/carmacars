# Metadata inside every car photo and cutout (REQ-1098)

Every new car photo, size and cutout now gets its title, description, keywords, creator and rights written into the image file (XMP and EXIF). The text differs for each image of one car (view, size, position, cutout). A background job stamps the files already stored, 25 per run.

## For Admin
- No screen change. Images downloaded from a listing show the car, view and photo number in their file properties
- Each image of a car has its own title, description and keywords

## For Fleet
- Photos and cutouts uploaded for a car carry that car's year, make, model and colour in the file

## Guides

No guide change: the metadata is automatic and is not a workflow step a guide describes.
