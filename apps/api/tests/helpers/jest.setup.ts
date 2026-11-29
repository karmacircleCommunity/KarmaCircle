import { closeDatabase } from "../../src/config/database";
import { resetDatabase } from "../../src/db/reset";

// Every test starts from empty tables, including the first one in a file. The
// files share one database, so jest.config.js runs them one at a time.
beforeAll(resetDatabase);

afterEach(resetDatabase);

afterAll(closeDatabase);
