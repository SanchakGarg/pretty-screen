import type { Macro } from "../logic/contract";

/** The macros of the real November, from its config copies (without the hidden ones). */
export const NOVEMBER_MACROS: Macro[] = [
 {
  "name": "CANCEL_PRINT",
  "description": "Cancel the print: lift off it, park at the back, heaters and part fan off (motors stay on)",
  "params": []
 },
 {
  "name": "clean_nozzle",
  "description": "",
  "params": [
   {
    "name": "PURGE",
    "value": "0"
   },
   {
    "name": "CLEAN",
    "value": "0"
   }
  ]
 },
 {
  "name": "FAIL_CHAMBER_LIGHT",
  "description": "",
  "params": []
 },
 {
  "name": "G32",
  "description": "",
  "params": []
 },
 {
  "name": "IDLE_CHAMBER_LIGHT",
  "description": "",
  "params": []
 },
 {
  "name": "LOAD_FILAMENT",
  "description": "Load filament: heat, feed and purge into the bucket, wipe, heater off. LOAD_FILAMENT TEMP=240",
  "params": [
   {
    "name": "TEMP",
    "value": ""
   }
  ]
 },
 {
  "name": "M600",
  "description": "Filament change: pause the print, then UNLOAD_FILAMENT, LOAD_FILAMENT and RESUME",
  "params": []
 },
 {
  "name": "PARK",
  "description": "Centre of the bed, at least 30 mm up (never lower than it is)",
  "params": []
 },
 {
  "name": "PAUSE",
  "description": "Pause the print: pull the filament back a little, lift off the print and park at the back",
  "params": []
 },
 {
  "name": "PRINT_END",
  "description": "",
  "params": []
 },
 {
  "name": "PRINT_START",
  "description": "",
  "params": [
   {
    "name": "BED",
    "value": ""
   },
   {
    "name": "EXTRUDER",
    "value": ""
   },
   {
    "name": "CHAMBER",
    "value": "40"
   }
  ]
 },
 {
  "name": "PRINTING_CHAMBER_LIGHT",
  "description": "",
  "params": []
 },
 {
  "name": "RESUME",
  "description": "Resume the paused print: heat back up if it cooled, go back over the print, lower and carry on",
  "params": []
 },
 {
  "name": "set_logo_leds_off",
  "description": "",
  "params": []
 },
 {
  "name": "set_logo_leds_on",
  "description": "",
  "params": []
 },
 {
  "name": "set_nozzle_leds_off",
  "description": "",
  "params": []
 },
 {
  "name": "set_nozzle_leds_on",
  "description": "",
  "params": []
 },
 {
  "name": "SET_PAUSE_AT_LAYER",
  "description": "Enable/disable a pause if a given layer number is reached",
  "params": [
   {
    "name": "ENABLE",
    "value": ""
   },
   {
    "name": "LAYER",
    "value": ""
   },
   {
    "name": "MACRO",
    "value": ""
   }
  ]
 },
 {
  "name": "SET_PAUSE_NEXT_LAYER",
  "description": "Enable a pause if the next layer is reached",
  "params": [
   {
    "name": "ENABLE",
    "value": "1"
   },
   {
    "name": "MACRO",
    "value": ""
   }
  ]
 },
 {
  "name": "SET_PRINT_STATS_INFO",
  "description": "Overwrite, to get pause_next_layer and pause_at_layer feature",
  "params": [
   {
    "name": "CURRENT_LAYER",
    "value": ""
   }
  ]
 },
 {
  "name": "status_busy",
  "description": "",
  "params": []
 },
 {
  "name": "status_calibrating_z",
  "description": "",
  "params": []
 },
 {
  "name": "status_cleaning",
  "description": "",
  "params": []
 },
 {
  "name": "status_cooling",
  "description": "",
  "params": []
 },
 {
  "name": "status_heating",
  "description": "",
  "params": []
 },
 {
  "name": "status_homing",
  "description": "",
  "params": []
 },
 {
  "name": "status_leveling",
  "description": "",
  "params": []
 },
 {
  "name": "status_meshing",
  "description": "",
  "params": []
 },
 {
  "name": "status_off",
  "description": "",
  "params": []
 },
 {
  "name": "status_part_ready",
  "description": "",
  "params": []
 },
 {
  "name": "status_printing",
  "description": "",
  "params": []
 },
 {
  "name": "status_ready",
  "description": "",
  "params": []
 },
 {
  "name": "UNLOAD_FILAMENT",
  "description": "Unload filament: heat, purge into the bucket, wipe, pull it out, heater off. UNLOAD_FILAMENT TEMP=240",
  "params": [
   {
    "name": "TEMP",
    "value": ""
   }
  ]
 },
 {
  "name": "WLED_ON",
  "description": "Turn WLED strip on using optional preset and resets led colors",
  "params": [
   {
    "name": "STRIP",
    "value": "chamber"
   },
   {
    "name": "PRESET",
    "value": "4"
   }
  ]
 }
];
