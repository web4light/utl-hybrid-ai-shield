# Basic Usage

Always prioritize using a supported framework over using the generated SDK
directly. Supported frameworks simplify the developer experience and help ensure
best practices are followed.





## Advanced Usage
If a user is not using a supported framework, they can use the generated SDK directly.

Here's an example of how to use it with the first 5 operations:

```js
import { upsertMyProfile, createFormTemplate, deleteMyFormTemplate, listPublicLanguagePacks, listMyFormTemplates, getMyFormTemplate, getMyProfile } from '@utl-shield/dataconnect';


// Operation UpsertMyProfile:  For variables, look at type UpsertMyProfileVars in ../index.d.ts
const { data } = await UpsertMyProfile(dataConnect, upsertMyProfileVars);

// Operation CreateFormTemplate:  For variables, look at type CreateFormTemplateVars in ../index.d.ts
const { data } = await CreateFormTemplate(dataConnect, createFormTemplateVars);

// Operation DeleteMyFormTemplate:  For variables, look at type DeleteMyFormTemplateVars in ../index.d.ts
const { data } = await DeleteMyFormTemplate(dataConnect, deleteMyFormTemplateVars);

// Operation ListPublicLanguagePacks: 
const { data } = await ListPublicLanguagePacks(dataConnect);

// Operation ListMyFormTemplates: 
const { data } = await ListMyFormTemplates(dataConnect);

// Operation GetMyFormTemplate:  For variables, look at type GetMyFormTemplateVars in ../index.d.ts
const { data } = await GetMyFormTemplate(dataConnect, getMyFormTemplateVars);

// Operation GetMyProfile: 
const { data } = await GetMyProfile(dataConnect);


```