import { ModuleRegistry, ClientSideRowModelModule, TextEditorModule, NumberEditorModule, TextFilterModule, NumberFilterModule } from 'ag-grid-community';
// The modules a client side grid with sort, filter and edit needs. Nothing else is registered.
ModuleRegistry.registerModules([ClientSideRowModelModule, TextEditorModule, NumberEditorModule, TextFilterModule, NumberFilterModule]);
import './agCommon';
