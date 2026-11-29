# Generated TypeScript README
This README will guide you through the process of using the generated JavaScript SDK package for the connector `utl-shield`. It will also provide examples on how to use your generated SDK to call your Data Connect queries and mutations.

***NOTE:** This README is generated alongside the generated SDK. If you make changes to this file, they will be overwritten when the SDK is regenerated.*

# Table of Contents
- [**Overview**](#generated-javascript-readme)
- [**Accessing the connector**](#accessing-the-connector)
  - [*Connecting to the local Emulator*](#connecting-to-the-local-emulator)
- [**Queries**](#queries)
  - [*ListPublicLanguagePacks*](#listpubliclanguagepacks)
  - [*ListMyFormTemplates*](#listmyformtemplates)
  - [*GetMyFormTemplate*](#getmyformtemplate)
  - [*GetMyProfile*](#getmyprofile)
- [**Mutations**](#mutations)
  - [*UpsertMyProfile*](#upsertmyprofile)
  - [*CreateFormTemplate*](#createformtemplate)
  - [*DeleteMyFormTemplate*](#deletemyformtemplate)

# Accessing the connector
A connector is a collection of Queries and Mutations. One SDK is generated for each connector - this SDK is generated for the connector `utl-shield`. You can find more information about connectors in the [Data Connect documentation](https://firebase.google.com/docs/data-connect#how-does).

You can use this generated SDK by importing from the package `@utl-shield/dataconnect` as shown below. Both CommonJS and ESM imports are supported.

You can also follow the instructions from the [Data Connect documentation](https://firebase.google.com/docs/data-connect/web-sdk#set-client).

```typescript
import { getDataConnect } from 'firebase/data-connect';
import { connectorConfig } from '@utl-shield/dataconnect';

const dataConnect = getDataConnect(connectorConfig);
```

## Connecting to the local Emulator
By default, the connector will connect to the production service.

To connect to the emulator, you can use the following code.
You can also follow the emulator instructions from the [Data Connect documentation](https://firebase.google.com/docs/data-connect/web-sdk#instrument-clients).

```typescript
import { connectDataConnectEmulator, getDataConnect } from 'firebase/data-connect';
import { connectorConfig } from '@utl-shield/dataconnect';

const dataConnect = getDataConnect(connectorConfig);
connectDataConnectEmulator(dataConnect, 'localhost', 9399);
```

After it's initialized, you can call your Data Connect [queries](#queries) and [mutations](#mutations) from your generated SDK.

# Queries

There are two ways to execute a Data Connect Query using the generated Web SDK:
- Using a Query Reference function, which returns a `QueryRef`
  - The `QueryRef` can be used as an argument to `executeQuery()`, which will execute the Query and return a `QueryPromise`
- Using an action shortcut function, which returns a `QueryPromise`
  - Calling the action shortcut function will execute the Query and return a `QueryPromise`

The following is true for both the action shortcut function and the `QueryRef` function:
- The `QueryPromise` returned will resolve to the result of the Query once it has finished executing
- If the Query accepts arguments, both the action shortcut function and the `QueryRef` function accept a single argument: an object that contains all the required variables (and the optional variables) for the Query
- Both functions can be called with or without passing in a `DataConnect` instance as an argument. If no `DataConnect` argument is passed in, then the generated SDK will call `getDataConnect(connectorConfig)` behind the scenes for you.

Below are examples of how to use the `utl-shield` connector's generated functions to execute each query. You can also follow the examples from the [Data Connect documentation](https://firebase.google.com/docs/data-connect/web-sdk#using-queries).

## ListPublicLanguagePacks
You can execute the `ListPublicLanguagePacks` query using the following action shortcut function, or by calling `executeQuery()` after calling the following `QueryRef` function, both of which are defined in [dataconnect/index.d.ts](./index.d.ts):
```typescript
listPublicLanguagePacks(options?: ExecuteQueryOptions): QueryPromise<ListPublicLanguagePacksData, undefined>;

interface ListPublicLanguagePacksRef {
  ...
  /* Allow users to create refs without passing in DataConnect */
  (): QueryRef<ListPublicLanguagePacksData, undefined>;
}
export const listPublicLanguagePacksRef: ListPublicLanguagePacksRef;
```
You can also pass in a `DataConnect` instance to the action shortcut function or `QueryRef` function.
```typescript
listPublicLanguagePacks(dc: DataConnect, options?: ExecuteQueryOptions): QueryPromise<ListPublicLanguagePacksData, undefined>;

interface ListPublicLanguagePacksRef {
  ...
  (dc: DataConnect): QueryRef<ListPublicLanguagePacksData, undefined>;
}
export const listPublicLanguagePacksRef: ListPublicLanguagePacksRef;
```

If you need the name of the operation without creating a ref, you can retrieve the operation name by calling the `operationName` property on the listPublicLanguagePacksRef:
```typescript
const name = listPublicLanguagePacksRef.operationName;
console.log(name);
```

### Variables
The `ListPublicLanguagePacks` query has no variables.
### Return Type
Recall that executing the `ListPublicLanguagePacks` query returns a `QueryPromise` that resolves to an object with a `data` property.

The `data` property is an object of type `ListPublicLanguagePacksData`, which is defined in [dataconnect/index.d.ts](./index.d.ts). It has the following fields:
```typescript
export interface ListPublicLanguagePacksData {
  publicLanguagePacks: ({
    id: UUIDString;
    code: string;
    name: string;
    modelVersion: string;
    supportsOnDevice: boolean;
    updatedAt: TimestampString;
  } & PublicLanguagePack_Key)[];
}
```
### Using `ListPublicLanguagePacks`'s action shortcut function

```typescript
import { getDataConnect } from 'firebase/data-connect';
import { connectorConfig, listPublicLanguagePacks } from '@utl-shield/dataconnect';


// Call the `listPublicLanguagePacks()` function to execute the query.
// You can use the `await` keyword to wait for the promise to resolve.
const { data } = await listPublicLanguagePacks();

// You can also pass in a `DataConnect` instance to the action shortcut function.
const dataConnect = getDataConnect(connectorConfig);
const { data } = await listPublicLanguagePacks(dataConnect);

console.log(data.publicLanguagePacks);

// Or, you can use the `Promise` API.
listPublicLanguagePacks().then((response) => {
  const data = response.data;
  console.log(data.publicLanguagePacks);
});
```

### Using `ListPublicLanguagePacks`'s `QueryRef` function

```typescript
import { getDataConnect, executeQuery } from 'firebase/data-connect';
import { connectorConfig, listPublicLanguagePacksRef } from '@utl-shield/dataconnect';


// Call the `listPublicLanguagePacksRef()` function to get a reference to the query.
const ref = listPublicLanguagePacksRef();

// You can also pass in a `DataConnect` instance to the `QueryRef` function.
const dataConnect = getDataConnect(connectorConfig);
const ref = listPublicLanguagePacksRef(dataConnect);

// Call `executeQuery()` on the reference to execute the query.
// You can use the `await` keyword to wait for the promise to resolve.
const { data } = await executeQuery(ref);

console.log(data.publicLanguagePacks);

// Or, you can use the `Promise` API.
executeQuery(ref).then((response) => {
  const data = response.data;
  console.log(data.publicLanguagePacks);
});
```

## ListMyFormTemplates
You can execute the `ListMyFormTemplates` query using the following action shortcut function, or by calling `executeQuery()` after calling the following `QueryRef` function, both of which are defined in [dataconnect/index.d.ts](./index.d.ts):
```typescript
listMyFormTemplates(options?: ExecuteQueryOptions): QueryPromise<ListMyFormTemplatesData, undefined>;

interface ListMyFormTemplatesRef {
  ...
  /* Allow users to create refs without passing in DataConnect */
  (): QueryRef<ListMyFormTemplatesData, undefined>;
}
export const listMyFormTemplatesRef: ListMyFormTemplatesRef;
```
You can also pass in a `DataConnect` instance to the action shortcut function or `QueryRef` function.
```typescript
listMyFormTemplates(dc: DataConnect, options?: ExecuteQueryOptions): QueryPromise<ListMyFormTemplatesData, undefined>;

interface ListMyFormTemplatesRef {
  ...
  (dc: DataConnect): QueryRef<ListMyFormTemplatesData, undefined>;
}
export const listMyFormTemplatesRef: ListMyFormTemplatesRef;
```

If you need the name of the operation without creating a ref, you can retrieve the operation name by calling the `operationName` property on the listMyFormTemplatesRef:
```typescript
const name = listMyFormTemplatesRef.operationName;
console.log(name);
```

### Variables
The `ListMyFormTemplates` query has no variables.
### Return Type
Recall that executing the `ListMyFormTemplates` query returns a `QueryPromise` that resolves to an object with a `data` property.

The `data` property is an object of type `ListMyFormTemplatesData`, which is defined in [dataconnect/index.d.ts](./index.d.ts). It has the following fields:
```typescript
export interface ListMyFormTemplatesData {
  formTemplates: ({
    id: UUIDString;
    title: string;
    sourceLanguage: string;
    targetLanguage: string;
    sha256Digest: string;
    inferenceRoute: InferenceRoute;
    isPiiProtected: boolean;
    createdAt: TimestampString;
    updatedAt: TimestampString;
  } & FormTemplate_Key)[];
}
```
### Using `ListMyFormTemplates`'s action shortcut function

```typescript
import { getDataConnect } from 'firebase/data-connect';
import { connectorConfig, listMyFormTemplates } from '@utl-shield/dataconnect';


// Call the `listMyFormTemplates()` function to execute the query.
// You can use the `await` keyword to wait for the promise to resolve.
const { data } = await listMyFormTemplates();

// You can also pass in a `DataConnect` instance to the action shortcut function.
const dataConnect = getDataConnect(connectorConfig);
const { data } = await listMyFormTemplates(dataConnect);

console.log(data.formTemplates);

// Or, you can use the `Promise` API.
listMyFormTemplates().then((response) => {
  const data = response.data;
  console.log(data.formTemplates);
});
```

### Using `ListMyFormTemplates`'s `QueryRef` function

```typescript
import { getDataConnect, executeQuery } from 'firebase/data-connect';
import { connectorConfig, listMyFormTemplatesRef } from '@utl-shield/dataconnect';


// Call the `listMyFormTemplatesRef()` function to get a reference to the query.
const ref = listMyFormTemplatesRef();

// You can also pass in a `DataConnect` instance to the `QueryRef` function.
const dataConnect = getDataConnect(connectorConfig);
const ref = listMyFormTemplatesRef(dataConnect);

// Call `executeQuery()` on the reference to execute the query.
// You can use the `await` keyword to wait for the promise to resolve.
const { data } = await executeQuery(ref);

console.log(data.formTemplates);

// Or, you can use the `Promise` API.
executeQuery(ref).then((response) => {
  const data = response.data;
  console.log(data.formTemplates);
});
```

## GetMyFormTemplate
You can execute the `GetMyFormTemplate` query using the following action shortcut function, or by calling `executeQuery()` after calling the following `QueryRef` function, both of which are defined in [dataconnect/index.d.ts](./index.d.ts):
```typescript
getMyFormTemplate(vars: GetMyFormTemplateVariables, options?: ExecuteQueryOptions): QueryPromise<GetMyFormTemplateData, GetMyFormTemplateVariables>;

interface GetMyFormTemplateRef {
  ...
  /* Allow users to create refs without passing in DataConnect */
  (vars: GetMyFormTemplateVariables): QueryRef<GetMyFormTemplateData, GetMyFormTemplateVariables>;
}
export const getMyFormTemplateRef: GetMyFormTemplateRef;
```
You can also pass in a `DataConnect` instance to the action shortcut function or `QueryRef` function.
```typescript
getMyFormTemplate(dc: DataConnect, vars: GetMyFormTemplateVariables, options?: ExecuteQueryOptions): QueryPromise<GetMyFormTemplateData, GetMyFormTemplateVariables>;

interface GetMyFormTemplateRef {
  ...
  (dc: DataConnect, vars: GetMyFormTemplateVariables): QueryRef<GetMyFormTemplateData, GetMyFormTemplateVariables>;
}
export const getMyFormTemplateRef: GetMyFormTemplateRef;
```

If you need the name of the operation without creating a ref, you can retrieve the operation name by calling the `operationName` property on the getMyFormTemplateRef:
```typescript
const name = getMyFormTemplateRef.operationName;
console.log(name);
```

### Variables
The `GetMyFormTemplate` query requires an argument of type `GetMyFormTemplateVariables`, which is defined in [dataconnect/index.d.ts](./index.d.ts). It has the following fields:

```typescript
export interface GetMyFormTemplateVariables {
  id: UUIDString;
}
```
### Return Type
Recall that executing the `GetMyFormTemplate` query returns a `QueryPromise` that resolves to an object with a `data` property.

The `data` property is an object of type `GetMyFormTemplateData`, which is defined in [dataconnect/index.d.ts](./index.d.ts). It has the following fields:
```typescript
export interface GetMyFormTemplateData {
  formTemplate?: {
    id: UUIDString;
    title: string;
    sourceLanguage: string;
    targetLanguage: string;
    sha256Digest: string;
    inferenceRoute: InferenceRoute;
    isPiiProtected: boolean;
    createdAt: TimestampString;
    updatedAt: TimestampString;
  } & FormTemplate_Key;
}
```
### Using `GetMyFormTemplate`'s action shortcut function

```typescript
import { getDataConnect } from 'firebase/data-connect';
import { connectorConfig, getMyFormTemplate, GetMyFormTemplateVariables } from '@utl-shield/dataconnect';

// The `GetMyFormTemplate` query requires an argument of type `GetMyFormTemplateVariables`:
const getMyFormTemplateVars: GetMyFormTemplateVariables = {
  id: ..., 
};

// Call the `getMyFormTemplate()` function to execute the query.
// You can use the `await` keyword to wait for the promise to resolve.
const { data } = await getMyFormTemplate(getMyFormTemplateVars);
// Variables can be defined inline as well.
const { data } = await getMyFormTemplate({ id: ..., });

// You can also pass in a `DataConnect` instance to the action shortcut function.
const dataConnect = getDataConnect(connectorConfig);
const { data } = await getMyFormTemplate(dataConnect, getMyFormTemplateVars);

console.log(data.formTemplate);

// Or, you can use the `Promise` API.
getMyFormTemplate(getMyFormTemplateVars).then((response) => {
  const data = response.data;
  console.log(data.formTemplate);
});
```

### Using `GetMyFormTemplate`'s `QueryRef` function

```typescript
import { getDataConnect, executeQuery } from 'firebase/data-connect';
import { connectorConfig, getMyFormTemplateRef, GetMyFormTemplateVariables } from '@utl-shield/dataconnect';

// The `GetMyFormTemplate` query requires an argument of type `GetMyFormTemplateVariables`:
const getMyFormTemplateVars: GetMyFormTemplateVariables = {
  id: ..., 
};

// Call the `getMyFormTemplateRef()` function to get a reference to the query.
const ref = getMyFormTemplateRef(getMyFormTemplateVars);
// Variables can be defined inline as well.
const ref = getMyFormTemplateRef({ id: ..., });

// You can also pass in a `DataConnect` instance to the `QueryRef` function.
const dataConnect = getDataConnect(connectorConfig);
const ref = getMyFormTemplateRef(dataConnect, getMyFormTemplateVars);

// Call `executeQuery()` on the reference to execute the query.
// You can use the `await` keyword to wait for the promise to resolve.
const { data } = await executeQuery(ref);

console.log(data.formTemplate);

// Or, you can use the `Promise` API.
executeQuery(ref).then((response) => {
  const data = response.data;
  console.log(data.formTemplate);
});
```

## GetMyProfile
You can execute the `GetMyProfile` query using the following action shortcut function, or by calling `executeQuery()` after calling the following `QueryRef` function, both of which are defined in [dataconnect/index.d.ts](./index.d.ts):
```typescript
getMyProfile(options?: ExecuteQueryOptions): QueryPromise<GetMyProfileData, undefined>;

interface GetMyProfileRef {
  ...
  /* Allow users to create refs without passing in DataConnect */
  (): QueryRef<GetMyProfileData, undefined>;
}
export const getMyProfileRef: GetMyProfileRef;
```
You can also pass in a `DataConnect` instance to the action shortcut function or `QueryRef` function.
```typescript
getMyProfile(dc: DataConnect, options?: ExecuteQueryOptions): QueryPromise<GetMyProfileData, undefined>;

interface GetMyProfileRef {
  ...
  (dc: DataConnect): QueryRef<GetMyProfileData, undefined>;
}
export const getMyProfileRef: GetMyProfileRef;
```

If you need the name of the operation without creating a ref, you can retrieve the operation name by calling the `operationName` property on the getMyProfileRef:
```typescript
const name = getMyProfileRef.operationName;
console.log(name);
```

### Variables
The `GetMyProfile` query has no variables.
### Return Type
Recall that executing the `GetMyProfile` query returns a `QueryPromise` that resolves to an object with a `data` property.

The `data` property is an object of type `GetMyProfileData`, which is defined in [dataconnect/index.d.ts](./index.d.ts). It has the following fields:
```typescript
export interface GetMyProfileData {
  user?: {
    uid: string;
    email?: string | null;
    displayName?: string | null;
    publicKeySha256?: string | null;
    createdAt: TimestampString;
  } & User_Key;
}
```
### Using `GetMyProfile`'s action shortcut function

```typescript
import { getDataConnect } from 'firebase/data-connect';
import { connectorConfig, getMyProfile } from '@utl-shield/dataconnect';


// Call the `getMyProfile()` function to execute the query.
// You can use the `await` keyword to wait for the promise to resolve.
const { data } = await getMyProfile();

// You can also pass in a `DataConnect` instance to the action shortcut function.
const dataConnect = getDataConnect(connectorConfig);
const { data } = await getMyProfile(dataConnect);

console.log(data.user);

// Or, you can use the `Promise` API.
getMyProfile().then((response) => {
  const data = response.data;
  console.log(data.user);
});
```

### Using `GetMyProfile`'s `QueryRef` function

```typescript
import { getDataConnect, executeQuery } from 'firebase/data-connect';
import { connectorConfig, getMyProfileRef } from '@utl-shield/dataconnect';


// Call the `getMyProfileRef()` function to get a reference to the query.
const ref = getMyProfileRef();

// You can also pass in a `DataConnect` instance to the `QueryRef` function.
const dataConnect = getDataConnect(connectorConfig);
const ref = getMyProfileRef(dataConnect);

// Call `executeQuery()` on the reference to execute the query.
// You can use the `await` keyword to wait for the promise to resolve.
const { data } = await executeQuery(ref);

console.log(data.user);

// Or, you can use the `Promise` API.
executeQuery(ref).then((response) => {
  const data = response.data;
  console.log(data.user);
});
```

# Mutations

There are two ways to execute a Data Connect Mutation using the generated Web SDK:
- Using a Mutation Reference function, which returns a `MutationRef`
  - The `MutationRef` can be used as an argument to `executeMutation()`, which will execute the Mutation and return a `MutationPromise`
- Using an action shortcut function, which returns a `MutationPromise`
  - Calling the action shortcut function will execute the Mutation and return a `MutationPromise`

The following is true for both the action shortcut function and the `MutationRef` function:
- The `MutationPromise` returned will resolve to the result of the Mutation once it has finished executing
- If the Mutation accepts arguments, both the action shortcut function and the `MutationRef` function accept a single argument: an object that contains all the required variables (and the optional variables) for the Mutation
- Both functions can be called with or without passing in a `DataConnect` instance as an argument. If no `DataConnect` argument is passed in, then the generated SDK will call `getDataConnect(connectorConfig)` behind the scenes for you.

Below are examples of how to use the `utl-shield` connector's generated functions to execute each mutation. You can also follow the examples from the [Data Connect documentation](https://firebase.google.com/docs/data-connect/web-sdk#using-mutations).

## UpsertMyProfile
You can execute the `UpsertMyProfile` mutation using the following action shortcut function, or by calling `executeMutation()` after calling the following `MutationRef` function, both of which are defined in [dataconnect/index.d.ts](./index.d.ts):
```typescript
upsertMyProfile(vars?: UpsertMyProfileVariables): MutationPromise<UpsertMyProfileData, UpsertMyProfileVariables>;

interface UpsertMyProfileRef {
  ...
  /* Allow users to create refs without passing in DataConnect */
  (vars?: UpsertMyProfileVariables): MutationRef<UpsertMyProfileData, UpsertMyProfileVariables>;
}
export const upsertMyProfileRef: UpsertMyProfileRef;
```
You can also pass in a `DataConnect` instance to the action shortcut function or `MutationRef` function.
```typescript
upsertMyProfile(dc: DataConnect, vars?: UpsertMyProfileVariables): MutationPromise<UpsertMyProfileData, UpsertMyProfileVariables>;

interface UpsertMyProfileRef {
  ...
  (dc: DataConnect, vars?: UpsertMyProfileVariables): MutationRef<UpsertMyProfileData, UpsertMyProfileVariables>;
}
export const upsertMyProfileRef: UpsertMyProfileRef;
```

If you need the name of the operation without creating a ref, you can retrieve the operation name by calling the `operationName` property on the upsertMyProfileRef:
```typescript
const name = upsertMyProfileRef.operationName;
console.log(name);
```

### Variables
The `UpsertMyProfile` mutation has an optional argument of type `UpsertMyProfileVariables`, which is defined in [dataconnect/index.d.ts](./index.d.ts). It has the following fields:

```typescript
export interface UpsertMyProfileVariables {
  email?: string | null;
  displayName?: string | null;
  publicKeySha256?: string | null;
}
```
### Return Type
Recall that executing the `UpsertMyProfile` mutation returns a `MutationPromise` that resolves to an object with a `data` property.

The `data` property is an object of type `UpsertMyProfileData`, which is defined in [dataconnect/index.d.ts](./index.d.ts). It has the following fields:
```typescript
export interface UpsertMyProfileData {
  user_upsert: User_Key;
}
```
### Using `UpsertMyProfile`'s action shortcut function

```typescript
import { getDataConnect } from 'firebase/data-connect';
import { connectorConfig, upsertMyProfile, UpsertMyProfileVariables } from '@utl-shield/dataconnect';

// The `UpsertMyProfile` mutation has an optional argument of type `UpsertMyProfileVariables`:
const upsertMyProfileVars: UpsertMyProfileVariables = {
  email: ..., // optional
  displayName: ..., // optional
  publicKeySha256: ..., // optional
};

// Call the `upsertMyProfile()` function to execute the mutation.
// You can use the `await` keyword to wait for the promise to resolve.
const { data } = await upsertMyProfile(upsertMyProfileVars);
// Variables can be defined inline as well.
const { data } = await upsertMyProfile({ email: ..., displayName: ..., publicKeySha256: ..., });
// Since all variables are optional for this mutation, you can omit the `UpsertMyProfileVariables` argument.
const { data } = await upsertMyProfile();

// You can also pass in a `DataConnect` instance to the action shortcut function.
const dataConnect = getDataConnect(connectorConfig);
const { data } = await upsertMyProfile(dataConnect, upsertMyProfileVars);

console.log(data.user_upsert);

// Or, you can use the `Promise` API.
upsertMyProfile(upsertMyProfileVars).then((response) => {
  const data = response.data;
  console.log(data.user_upsert);
});
```

### Using `UpsertMyProfile`'s `MutationRef` function

```typescript
import { getDataConnect, executeMutation } from 'firebase/data-connect';
import { connectorConfig, upsertMyProfileRef, UpsertMyProfileVariables } from '@utl-shield/dataconnect';

// The `UpsertMyProfile` mutation has an optional argument of type `UpsertMyProfileVariables`:
const upsertMyProfileVars: UpsertMyProfileVariables = {
  email: ..., // optional
  displayName: ..., // optional
  publicKeySha256: ..., // optional
};

// Call the `upsertMyProfileRef()` function to get a reference to the mutation.
const ref = upsertMyProfileRef(upsertMyProfileVars);
// Variables can be defined inline as well.
const ref = upsertMyProfileRef({ email: ..., displayName: ..., publicKeySha256: ..., });
// Since all variables are optional for this mutation, you can omit the `UpsertMyProfileVariables` argument.
const ref = upsertMyProfileRef();

// You can also pass in a `DataConnect` instance to the `MutationRef` function.
const dataConnect = getDataConnect(connectorConfig);
const ref = upsertMyProfileRef(dataConnect, upsertMyProfileVars);

// Call `executeMutation()` on the reference to execute the mutation.
// You can use the `await` keyword to wait for the promise to resolve.
const { data } = await executeMutation(ref);

console.log(data.user_upsert);

// Or, you can use the `Promise` API.
executeMutation(ref).then((response) => {
  const data = response.data;
  console.log(data.user_upsert);
});
```

## CreateFormTemplate
You can execute the `CreateFormTemplate` mutation using the following action shortcut function, or by calling `executeMutation()` after calling the following `MutationRef` function, both of which are defined in [dataconnect/index.d.ts](./index.d.ts):
```typescript
createFormTemplate(vars: CreateFormTemplateVariables): MutationPromise<CreateFormTemplateData, CreateFormTemplateVariables>;

interface CreateFormTemplateRef {
  ...
  /* Allow users to create refs without passing in DataConnect */
  (vars: CreateFormTemplateVariables): MutationRef<CreateFormTemplateData, CreateFormTemplateVariables>;
}
export const createFormTemplateRef: CreateFormTemplateRef;
```
You can also pass in a `DataConnect` instance to the action shortcut function or `MutationRef` function.
```typescript
createFormTemplate(dc: DataConnect, vars: CreateFormTemplateVariables): MutationPromise<CreateFormTemplateData, CreateFormTemplateVariables>;

interface CreateFormTemplateRef {
  ...
  (dc: DataConnect, vars: CreateFormTemplateVariables): MutationRef<CreateFormTemplateData, CreateFormTemplateVariables>;
}
export const createFormTemplateRef: CreateFormTemplateRef;
```

If you need the name of the operation without creating a ref, you can retrieve the operation name by calling the `operationName` property on the createFormTemplateRef:
```typescript
const name = createFormTemplateRef.operationName;
console.log(name);
```

### Variables
The `CreateFormTemplate` mutation requires an argument of type `CreateFormTemplateVariables`, which is defined in [dataconnect/index.d.ts](./index.d.ts). It has the following fields:

```typescript
export interface CreateFormTemplateVariables {
  title: string;
  sourceLanguage: string;
  targetLanguage: string;
  sha256Digest: string;
  inferenceRoute: InferenceRoute;
  isPiiProtected: boolean;
}
```
### Return Type
Recall that executing the `CreateFormTemplate` mutation returns a `MutationPromise` that resolves to an object with a `data` property.

The `data` property is an object of type `CreateFormTemplateData`, which is defined in [dataconnect/index.d.ts](./index.d.ts). It has the following fields:
```typescript
export interface CreateFormTemplateData {
  formTemplate_insert: FormTemplate_Key;
}
```
### Using `CreateFormTemplate`'s action shortcut function

```typescript
import { getDataConnect } from 'firebase/data-connect';
import { connectorConfig, createFormTemplate, CreateFormTemplateVariables } from '@utl-shield/dataconnect';

// The `CreateFormTemplate` mutation requires an argument of type `CreateFormTemplateVariables`:
const createFormTemplateVars: CreateFormTemplateVariables = {
  title: ..., 
  sourceLanguage: ..., 
  targetLanguage: ..., 
  sha256Digest: ..., 
  inferenceRoute: ..., 
  isPiiProtected: ..., 
};

// Call the `createFormTemplate()` function to execute the mutation.
// You can use the `await` keyword to wait for the promise to resolve.
const { data } = await createFormTemplate(createFormTemplateVars);
// Variables can be defined inline as well.
const { data } = await createFormTemplate({ title: ..., sourceLanguage: ..., targetLanguage: ..., sha256Digest: ..., inferenceRoute: ..., isPiiProtected: ..., });

// You can also pass in a `DataConnect` instance to the action shortcut function.
const dataConnect = getDataConnect(connectorConfig);
const { data } = await createFormTemplate(dataConnect, createFormTemplateVars);

console.log(data.formTemplate_insert);

// Or, you can use the `Promise` API.
createFormTemplate(createFormTemplateVars).then((response) => {
  const data = response.data;
  console.log(data.formTemplate_insert);
});
```

### Using `CreateFormTemplate`'s `MutationRef` function

```typescript
import { getDataConnect, executeMutation } from 'firebase/data-connect';
import { connectorConfig, createFormTemplateRef, CreateFormTemplateVariables } from '@utl-shield/dataconnect';

// The `CreateFormTemplate` mutation requires an argument of type `CreateFormTemplateVariables`:
const createFormTemplateVars: CreateFormTemplateVariables = {
  title: ..., 
  sourceLanguage: ..., 
  targetLanguage: ..., 
  sha256Digest: ..., 
  inferenceRoute: ..., 
  isPiiProtected: ..., 
};

// Call the `createFormTemplateRef()` function to get a reference to the mutation.
const ref = createFormTemplateRef(createFormTemplateVars);
// Variables can be defined inline as well.
const ref = createFormTemplateRef({ title: ..., sourceLanguage: ..., targetLanguage: ..., sha256Digest: ..., inferenceRoute: ..., isPiiProtected: ..., });

// You can also pass in a `DataConnect` instance to the `MutationRef` function.
const dataConnect = getDataConnect(connectorConfig);
const ref = createFormTemplateRef(dataConnect, createFormTemplateVars);

// Call `executeMutation()` on the reference to execute the mutation.
// You can use the `await` keyword to wait for the promise to resolve.
const { data } = await executeMutation(ref);

console.log(data.formTemplate_insert);

// Or, you can use the `Promise` API.
executeMutation(ref).then((response) => {
  const data = response.data;
  console.log(data.formTemplate_insert);
});
```

## DeleteMyFormTemplate
You can execute the `DeleteMyFormTemplate` mutation using the following action shortcut function, or by calling `executeMutation()` after calling the following `MutationRef` function, both of which are defined in [dataconnect/index.d.ts](./index.d.ts):
```typescript
deleteMyFormTemplate(vars: DeleteMyFormTemplateVariables): MutationPromise<DeleteMyFormTemplateData, DeleteMyFormTemplateVariables>;

interface DeleteMyFormTemplateRef {
  ...
  /* Allow users to create refs without passing in DataConnect */
  (vars: DeleteMyFormTemplateVariables): MutationRef<DeleteMyFormTemplateData, DeleteMyFormTemplateVariables>;
}
export const deleteMyFormTemplateRef: DeleteMyFormTemplateRef;
```
You can also pass in a `DataConnect` instance to the action shortcut function or `MutationRef` function.
```typescript
deleteMyFormTemplate(dc: DataConnect, vars: DeleteMyFormTemplateVariables): MutationPromise<DeleteMyFormTemplateData, DeleteMyFormTemplateVariables>;

interface DeleteMyFormTemplateRef {
  ...
  (dc: DataConnect, vars: DeleteMyFormTemplateVariables): MutationRef<DeleteMyFormTemplateData, DeleteMyFormTemplateVariables>;
}
export const deleteMyFormTemplateRef: DeleteMyFormTemplateRef;
```

If you need the name of the operation without creating a ref, you can retrieve the operation name by calling the `operationName` property on the deleteMyFormTemplateRef:
```typescript
const name = deleteMyFormTemplateRef.operationName;
console.log(name);
```

### Variables
The `DeleteMyFormTemplate` mutation requires an argument of type `DeleteMyFormTemplateVariables`, which is defined in [dataconnect/index.d.ts](./index.d.ts). It has the following fields:

```typescript
export interface DeleteMyFormTemplateVariables {
  id: UUIDString;
}
```
### Return Type
Recall that executing the `DeleteMyFormTemplate` mutation returns a `MutationPromise` that resolves to an object with a `data` property.

The `data` property is an object of type `DeleteMyFormTemplateData`, which is defined in [dataconnect/index.d.ts](./index.d.ts). It has the following fields:
```typescript
export interface DeleteMyFormTemplateData {
  formTemplate_delete?: FormTemplate_Key | null;
}
```
### Using `DeleteMyFormTemplate`'s action shortcut function

```typescript
import { getDataConnect } from 'firebase/data-connect';
import { connectorConfig, deleteMyFormTemplate, DeleteMyFormTemplateVariables } from '@utl-shield/dataconnect';

// The `DeleteMyFormTemplate` mutation requires an argument of type `DeleteMyFormTemplateVariables`:
const deleteMyFormTemplateVars: DeleteMyFormTemplateVariables = {
  id: ..., 
};

// Call the `deleteMyFormTemplate()` function to execute the mutation.
// You can use the `await` keyword to wait for the promise to resolve.
const { data } = await deleteMyFormTemplate(deleteMyFormTemplateVars);
// Variables can be defined inline as well.
const { data } = await deleteMyFormTemplate({ id: ..., });

// You can also pass in a `DataConnect` instance to the action shortcut function.
const dataConnect = getDataConnect(connectorConfig);
const { data } = await deleteMyFormTemplate(dataConnect, deleteMyFormTemplateVars);

console.log(data.formTemplate_delete);

// Or, you can use the `Promise` API.
deleteMyFormTemplate(deleteMyFormTemplateVars).then((response) => {
  const data = response.data;
  console.log(data.formTemplate_delete);
});
```

### Using `DeleteMyFormTemplate`'s `MutationRef` function

```typescript
import { getDataConnect, executeMutation } from 'firebase/data-connect';
import { connectorConfig, deleteMyFormTemplateRef, DeleteMyFormTemplateVariables } from '@utl-shield/dataconnect';

// The `DeleteMyFormTemplate` mutation requires an argument of type `DeleteMyFormTemplateVariables`:
const deleteMyFormTemplateVars: DeleteMyFormTemplateVariables = {
  id: ..., 
};

// Call the `deleteMyFormTemplateRef()` function to get a reference to the mutation.
const ref = deleteMyFormTemplateRef(deleteMyFormTemplateVars);
// Variables can be defined inline as well.
const ref = deleteMyFormTemplateRef({ id: ..., });

// You can also pass in a `DataConnect` instance to the `MutationRef` function.
const dataConnect = getDataConnect(connectorConfig);
const ref = deleteMyFormTemplateRef(dataConnect, deleteMyFormTemplateVars);

// Call `executeMutation()` on the reference to execute the mutation.
// You can use the `await` keyword to wait for the promise to resolve.
const { data } = await executeMutation(ref);

console.log(data.formTemplate_delete);

// Or, you can use the `Promise` API.
executeMutation(ref).then((response) => {
  const data = response.data;
  console.log(data.formTemplate_delete);
});
```

