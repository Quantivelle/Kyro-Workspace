import * as calculator from './calculator.js';
import * as jsonTool from './json-tool.js';
import * as textTransform from './text-transform.js';
import * as datetime from './datetime.js';
import * as clipboard from './clipboard.js';
import * as fileReader from './file-reader.js';
import * as webScraper from './web-scraper.js';
export const tools=[calculator,jsonTool,textTransform,datetime,clipboard,fileReader,webScraper];
export const getToolByName=name=>tools.find(tool=>tool.name===name);
